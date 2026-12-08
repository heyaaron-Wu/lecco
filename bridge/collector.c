#include "collector.h"

#include <dbus/dbus.h>
#include <stdbool.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>

#define BUS_PATH "/var/run/dbus/system_bus_socket"
#define MODEM_PATH "/ril_0"
#define OFONO "org.ofono"
#define OWNER_LEN 64

static enum result_code bus_error(const DBusError *e)
{
    if (!dbus_error_is_set(e)) return UNAVAILABLE;
    if (dbus_error_has_name(e, DBUS_ERROR_NO_REPLY) ||
        dbus_error_has_name(e, DBUS_ERROR_TIMEOUT) ||
        dbus_error_has_name(e, DBUS_ERROR_TIMED_OUT)) return TIMEOUT;
    if (dbus_error_has_name(e, DBUS_ERROR_ACCESS_DENIED) ||
        dbus_error_has_name(e, DBUS_ERROR_AUTH_FAILED)) return AUTH;
    if (dbus_error_has_name(e, DBUS_ERROR_NO_MEMORY)) return INTERNAL;
    return UNAVAILABLE;
}

static DBusMessage *method(DBusConnection *bus, const char *name, const char *path,
                           const char *interface, const char *member, const char *arg,
                           int64_t deadline, enum result_code *code)
{
    int64_t remaining = deadline - monotonic_ms();
    if (remaining <= 0) { *code = TIMEOUT; return NULL; }
    DBusMessage *request = dbus_message_new_method_call(name, path, interface, member);
    if (!request) { *code = INTERNAL; return NULL; }
    dbus_message_set_auto_start(request, FALSE);
    if (arg && !dbus_message_append_args(request, DBUS_TYPE_STRING, &arg, DBUS_TYPE_INVALID)) {
        dbus_message_unref(request);
        *code = INTERNAL;
        return NULL;
    }
    DBusError error = DBUS_ERROR_INIT;
    DBusMessage *reply = dbus_connection_send_with_reply_and_block(bus, request, (int)remaining, &error);
    *code = reply ? OK : bus_error(&error);
    dbus_error_free(&error);
    dbus_message_unref(request);
    return reply;
}

static enum result_code read_owner(DBusConnection *bus, int64_t deadline,
                                   char owner[OWNER_LEN])
{
    enum result_code code;
    DBusMessage *reply = method(bus, DBUS_SERVICE_DBUS, DBUS_PATH_DBUS, DBUS_INTERFACE_DBUS,
                                "GetNameOwner", OFONO, deadline, &code);
    if (!reply) return code;
    const char *value = NULL;
    if (!dbus_message_get_args(reply, NULL, DBUS_TYPE_STRING, &value, DBUS_TYPE_INVALID) ||
        value[0] != ':' || strlen(value) >= OWNER_LEN || !dbus_validate_bus_name(value, NULL)) {
        code = SCHEMA;
    } else {
        strcpy(owner, value);
    }
    dbus_message_unref(reply);
    return code;
}

static enum technology tech_value(const char *value)
{
    if (strcasecmp(value, "nr") == 0) return NR;
    if (strcasecmp(value, "lte") == 0) return LTE;
    if (strcasecmp(value, "umts") == 0) return UMTS;
    if (strcasecmp(value, "gsm") == 0) return GSM;
    return TECH_UNKNOWN;
}

static bool reg_value(const char *v, enum registration *out)
{
    static const char *const values[] = {
        "unknown", "registered", "roaming", "unregistered", "searching", "denied"
    };
    for (unsigned i = 0; i < sizeof(values) / sizeof(values[0]); ++i) {
        if (strcmp(v, values[i]) == 0) { *out = (enum registration)i; return true; }
    }
    return false;
}

/* Read only top-level a{sv} keys. Unknown properties never leave this process. */
static enum result_code read_dict(DBusMessage *reply, const char *owner,
                                  struct snapshot *s, bool cell)
{
    if (!dbus_message_has_sender(reply, owner) || !dbus_message_has_signature(reply, "a{sv}"))
        return SCHEMA;
    DBusMessageIter outer, array;
    if (!dbus_message_iter_init(reply, &outer)) return SCHEMA;
    dbus_message_iter_recurse(&outer, &array);
    static const char *const nr_signal_keys[] = {"ssRsrp", "ssRsrq", "ssSinr"};
    unsigned seen = 0, count = 0, signal_seen = 0;
    enum technology tech = TECH_UNKNOWN;
    bool strength_seen = false, pci_seen = false;
    while (dbus_message_iter_get_arg_type(&array) == DBUS_TYPE_DICT_ENTRY) {
        if (++count > 64) return SCHEMA;
        DBusMessageIter entry, value;
        dbus_message_iter_recurse(&array, &entry);
        const char *key;
        dbus_message_iter_get_basic(&entry, &key);
        dbus_message_iter_next(&entry);
        dbus_message_iter_recurse(&entry, &value);

        /* oFono defines Strength as an optional byte percentage. A malformed
         * or repeated property invalidates only the optional measurement. */
        if (!cell && strcmp(key, "Strength") == 0) {
            s->has_relative_strength = false;
            if (!strength_seen && dbus_message_iter_get_arg_type(&value) == DBUS_TYPE_BYTE) {
                unsigned char strength;
                dbus_message_iter_get_basic(&value, &strength);
                if (strength <= 100) {
                    s->relative_strength_pct = strength;
                    s->has_relative_strength = true;
                }
            }
            strength_seen = true;
            dbus_message_iter_next(&array);
            continue;
        }
        if (cell && strcmp(key, "PhysicalCellId") == 0) {
            s->has_pci = false;
            if (!pci_seen && dbus_message_iter_get_arg_type(&value) == DBUS_TYPE_UINT32) {
                dbus_message_iter_get_basic(&value, &s->pci);
                s->has_pci = s->pci <= 1007;
            }
            pci_seen = true;
            dbus_message_iter_next(&array);
            continue;
        }
        if (cell) {
            for (unsigned i = 0; i < NR_SIGNAL_COUNT; i++) {
                if (strcmp(key, nr_signal_keys[i]) != 0) continue;
                unsigned mask = 1U << i;
                s->nr_signal_present &= ~mask;
                if (!(signal_seen & mask) && dbus_message_iter_get_arg_type(&value) == DBUS_TYPE_INT32) {
                    dbus_message_iter_get_basic(&value, &s->nr_signal_raw[i]);
                    s->nr_signal_present |= mask;
                }
                signal_seen |= mask;
                break;
            }
        }

        unsigned bit = 0;
        uint32_t *number = NULL;
        if (strcmp(key, "Technology") == 0) bit = 1;
        else if (!cell && strcmp(key, "Status") == 0) bit = 2;
        else if (cell && strcmp(key, "NRARFCN") == 0) { bit = 2; number = &s->arfcn; }
        else if (cell && strcmp(key, "NCellId") == 0) { bit = 4; number = &s->nci; }
        else if (cell && strcmp(key, "TrackingAreaCode") == 0) { bit = 8; number = &s->tac; }
        if (bit) {
            if (seen & bit) return SCHEMA;
            seen |= bit;
            if (dbus_message_iter_get_arg_type(&value) != (number ? DBUS_TYPE_UINT32 : DBUS_TYPE_STRING))
                return SCHEMA;
            if (number) {
                dbus_message_iter_get_basic(&value, number);
            } else {
                const char *str;
                dbus_message_iter_get_basic(&value, &str);
                if (bit == 1) tech = tech_value(str);
                else if (!reg_value(str, &s->registration)) return SCHEMA;
            }
        }
        dbus_message_iter_next(&array);
    }
    if (cell) {
        return seen == 15 && tech == NR && s->arfcn <= 3279165 &&
               s->nci != 0 && s->tac <= 0xffffff ? OK : SCHEMA;
    }
    s->technology = tech;
    return seen & 2 ? OK : SCHEMA;
}

static struct snapshot collect(DBusConnection *bus, int64_t deadline)
{
    struct snapshot s = {.cell_code = NOT_AVAILABLE};
    char owner[OWNER_LEN], last_owner[OWNER_LEN];
    s.code = read_owner(bus, deadline, owner);
    if (s.code != OK) return s;
    DBusMessage *reply = method(bus, owner, MODEM_PATH, "org.ofono.NetworkRegistration",
                                "GetProperties", NULL, deadline - 150, &s.code);
    if (!reply) return s;
    s.code = read_dict(reply, owner, &s, false);
    dbus_message_unref(reply);
    if (s.code != OK) return s;
    if ((s.registration == REGISTERED || s.registration == ROAMING) && s.technology == NR) {
        reply = method(bus, owner, MODEM_PATH, "org.ofono.NetworkMonitor",
                       "GetServingCellInformation", NULL, deadline - 150, &s.cell_code);
        if (reply) {
            s.cell_code = read_dict(reply, owner, &s, true);
            dbus_message_unref(reply);
        }
    }
    s.code = read_owner(bus, deadline, last_owner);
    if (s.code == OK && strcmp(owner, last_owner) != 0) s.code = SOURCE_CHANGED;
    return s;
}

static void disconnect_bus(DBusConnection **bus)
{
    if (!*bus) return;
    dbus_connection_close(*bus);
    dbus_connection_unref(*bus);
    *bus = NULL;
}

static DBusConnection *connect_bus(enum result_code *code)
{
    DBusError error = DBUS_ERROR_INIT;
    DBusConnection *bus = dbus_connection_open_private("unix:path=" BUS_PATH, &error);
    if (bus) {
        dbus_connection_set_exit_on_disconnect(bus, FALSE);
        dbus_connection_set_max_message_size(bus, 16384);
        dbus_connection_set_max_received_size(bus, 32768);
        dbus_connection_set_max_message_unix_fds(bus, 0);
        /* Zero disables transport dispatch even when the queue is empty.
         * The per-message budget still rejects all passed descriptors. */
        dbus_connection_set_max_received_unix_fds(bus, 1);
        if (!dbus_bus_register(bus, &error)) disconnect_bus(&bus);
    }
    *code = bus ? OK : bus_error(&error);
    dbus_error_free(&error);
    return bus;
}

void collect_loop(int fd)
{
    DBusConnection *bus = NULL;
    struct thermal_snapshot thermal = {0};
    int64_t deadline;
    while (recv(fd, &deadline, sizeof(deadline), 0) == sizeof(deadline)) {
        struct snapshot s = {.code = UNAVAILABLE};
        if (bus && !dbus_connection_get_is_connected(bus)) disconnect_bus(&bus);
        if (!bus) bus = connect_bus(&s.code);
        if (bus) s = collect(bus, deadline);
        /* Only use spare time in the existing worker. A full D-Bus budget
         * cannot make the optional thermal read replace the radio result. */
        int64_t now = monotonic_ms();
        if (deadline - now > 100) refresh_thermal(&thermal, now + 25);
        s.thermal = thermal;
        if (send(fd, &s, sizeof(s), MSG_NOSIGNAL) != sizeof(s)) break;
    }
    disconnect_bus(&bus);
}
