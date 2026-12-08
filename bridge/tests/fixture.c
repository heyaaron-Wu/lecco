#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dbus/dbus.h>
#include <errno.h>
#include <grp.h>
#include <net/if.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/reboot.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

#define RETURN_ERROR 90
#define TEST_TOKEN "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
#define BASE "GET /v1/cellular HTTP/1.1\r\nHost: 127.0.0.1:17681\r\n"
#define AUTH "Authorization: Bearer " TEST_TOKEN "\r\n"

static DBusConnection *connect_bus(void)
{
    DBusError error = DBUS_ERROR_INIT;
    DBusConnection *bus = dbus_connection_open_private("unix:path=/var/run/dbus/system_bus_socket", &error);
    if (!bus || !dbus_bus_register(bus, &error)) {
        fprintf(stderr, "fixture connection failed: %s\n", error.name ? error.name : "UNKNOWN");
        exit(RETURN_ERROR);
    }
    return bus;
}

static void field(DBusMessageIter *array, const char *key, int type, const void *value)
{
    DBusMessageIter entry, variant;
    char signature[] = {(char)type, '\0'};
    if (!dbus_message_iter_open_container(array, DBUS_TYPE_DICT_ENTRY, NULL, &entry) ||
        !dbus_message_iter_append_basic(&entry, DBUS_TYPE_STRING, &key) ||
        !dbus_message_iter_open_container(&entry, DBUS_TYPE_VARIANT, signature, &variant) ||
        !dbus_message_iter_append_basic(&variant, type, value) ||
        !dbus_message_iter_close_container(&entry, &variant) ||
        !dbus_message_iter_close_container(array, &entry)) exit(RETURN_ERROR);
}

static int fixture_service(void)
{
    DBusConnection *bus = connect_bus();
    unsigned c5greg_calls=0, csq_calls=0;
    if (dbus_bus_request_name(bus, "org.ofono", DBUS_NAME_FLAG_DO_NOT_QUEUE, NULL) != DBUS_REQUEST_NAME_REPLY_PRIMARY_OWNER)
        return RETURN_ERROR;
    puts("OFONO_READY"); fflush(stdout);
    while (dbus_connection_read_write(bus, -1)) {
        DBusMessage *incoming;
        while ((incoming = dbus_connection_pop_message(bus))) {
            const char *interface = dbus_message_get_interface(incoming);
            const char *member = dbus_message_get_member(incoming);
            if (dbus_message_get_type(incoming) != DBUS_MESSAGE_TYPE_METHOD_CALL || !interface || !member) {
                dbus_message_unref(incoming);
                continue;
            }
            FILE *mode_fd = fopen("/tmp/ofono-mode", "r");
            char mode[16] = "";
            if (mode_fd) { (void)fgets(mode, sizeof(mode), mode_fd); fclose(mode_fd); }
            int reg = !strcmp(interface,"org.ofono.NetworkRegistration") && !strcmp(member,"GetProperties");
            int cell = !strcmp(interface,"org.ofono.NetworkMonitor") && !strcmp(member,"GetServingCellInformation");
            int at = !strcmp(interface,"org.ofono.Modem") && !strcmp(member,"SendAtcmd");
            puts(reg ? "REG" : cell ? "CELL" : at ? "MANUAL_FIXTURE" : "UNEXPECTED_METHOD"); fflush(stdout);
            DBusMessage *reply;
            if (at) {
                const char *command=NULL, *raw="ERROR\r\n";
                if (!dbus_message_get_args(incoming, NULL, DBUS_TYPE_STRING, &command, DBUS_TYPE_INVALID))
                    return RETURN_ERROR;
                if (!strcmp(command,"AT+CESQ")){
                    usleep(500000);
                    raw="   +CESQ: 99,99,255,255,26,42,45,90,61\r\n OK \r\n";
                } else if (!strcmp(command,"AT+CEREG?"))
                    raw="+CEREG: 2,1,112233,FEEDFACE,11\r\nOK\r\n";
                else if (!strcmp(command,"AT+CGMR"))
                    raw="TEST_R1.2.3\r\nOK\r\n";
                else if (!strcmp(command,"AT+CSQ")){
                    switch(csq_calls++){
                    case 0: raw="+CSQ: 18,0\r\nOK\r\n"; break;
                    case 1: raw="+CSQ : 18, 0\r\nOK\r\n"; break;
                    default: raw="+CME ERROR: 30\r\n"; break;
                    }
                }
                else if (!strcmp(command,"AT+VENDORINFO?"))
                    raw="AT+VENDORINFO?\r\n+VENDORINFO: fixture-ready\r\nOK\r\n";
                else if (!strcmp(command,"AT+CCID"))
                    raw="+CCID: 99999999999999999999\r\nOK\r\n";
                else if (!strcmp(command,"AT+CIMI"))
                    raw="999999999999999\r\nOK\r\n";
                else if (!strcmp(command,"AT+CGSN"))
                    raw="999999999999998\r\nOK\r\n";
                else if (!strcmp(command,"AT+CGMI"))
                    raw="8901234567891234567\r\nFixture Manufacturer\r\nOK\r\n";
                else if (!strcmp(command,"AT+CGMM"))
                    raw="Unit ABCDEF0000112233\r\n+CGMM: Fixture Model-2\r\nOK\r\n";
                else if (!strcmp(command,"AT+CFUN?"))
                    raw="+CFUN: 1\r\nOK\r\n";
                else if (!strcmp(command,"AT+CPIN?"))
                    raw="+CPIN: 012345\r\n+CPIN: SIM PIN\r\nOK\r\n";
                else if (!strcmp(command,"AT+COPS?"))
                    raw="+COPS: 0, 2, \"46000\", 7\r\nOK\r\n";
                else if (!strcmp(command,"AT+C5GREG?")){
                    if(c5greg_calls++){
                        dbus_message_unref(incoming);
                        continue;
                    }
                    raw="+C5GREG: 2,1,\"112233\",\"F12345678\",11,1,\"01\"\r\nOK\r\n";
                }
                reply=dbus_message_new_method_return(incoming);
                if (!reply || !dbus_message_append_args(reply,DBUS_TYPE_STRING,&raw,DBUS_TYPE_INVALID))
                    return RETURN_ERROR;
            } else if (!reg && !cell) {
                reply = dbus_message_new_error(incoming, DBUS_ERROR_UNKNOWN_METHOD, "fixture");
            } else if (cell && !strncmp(mode,"cell-timeout",12)) {
                dbus_message_unref(incoming);
                continue;
            } else {
                DBusMessageIter outer, array;
                reply = dbus_message_new_method_return(incoming);
                dbus_message_iter_init_append(reply, &outer);
                if (!dbus_message_iter_open_container(&outer, DBUS_TYPE_ARRAY, "{sv}", &array)) return RETURN_ERROR;
                const char *technology = !strncmp(mode,"lte",3) ? "lte" : "NR";
                const char *status = !strncmp(mode,"disconnected",12) ? "unregistered" : "registered";
                field(&array, "Technology", DBUS_TYPE_STRING, &technology);
                if (reg) {
                    field(&array, "Status", DBUS_TYPE_STRING, &status);
                    unsigned char strength = 57;
                    if (!strncmp(mode,"over-range",10)) strength = 101;
                    if (!strncmp(mode,"strength-zero",13)) strength = 0;
                    if (!strncmp(mode,"strength-max",12)) strength = 100;
                    if (!strncmp(mode,"bad-type",8))
                        field(&array, "Strength", DBUS_TYPE_STRING, &status);
                    else if (strncmp(mode,"missing",7))
                        field(&array, "Strength", DBUS_TYPE_BYTE, &strength);
                    if (!strncmp(mode,"duplicate",9))
                        field(&array, "Strength", DBUS_TYPE_BYTE, &strength);
                } else {
                    dbus_uint32_t arfcn = 721824, nci = 4294967295U, tac = 123456;
                    field(&array, "NRARFCN", DBUS_TYPE_UINT32, &arfcn);
                    if (!strncmp(mode,"bad-cell",8))
                        field(&array, "NCellId", DBUS_TYPE_STRING, &status);
                    else
                        field(&array, "NCellId", DBUS_TYPE_UINT32, &nci);
                    field(&array, "TrackingAreaCode", DBUS_TYPE_UINT32, &tac);
                    dbus_uint32_t pci = 99;
                    if (!strncmp(mode,"over-range",10)) pci = 1008;
                    if (!strncmp(mode,"strength-zero",13)) pci = 0;
                    if (!strncmp(mode,"strength-max",12)) pci = 1007;
                    if (!strncmp(mode,"bad-type",8))
                        field(&array, "PhysicalCellId", DBUS_TYPE_STRING, &status);
                    else if (strncmp(mode,"missing",7))
                        field(&array, "PhysicalCellId", DBUS_TYPE_UINT32, &pci);
                    if (!strncmp(mode,"duplicate",9))
                        field(&array, "PhysicalCellId", DBUS_TYPE_UINT32, &pci);
                    dbus_int32_t ss_rsrp = -83, ss_rsrq = -5, ss_sinr = 19;
                    if (strncmp(mode,"missing",7)) {
                        if (!strncmp(mode,"bad-type",8)) field(&array,"ssRsrp",DBUS_TYPE_STRING,&status);
                        else field(&array,"ssRsrp",DBUS_TYPE_INT32,&ss_rsrp);
                        field(&array,"ssRsrq",DBUS_TYPE_INT32,&ss_rsrq);
                        field(&array,"ssSinr",DBUS_TYPE_INT32,&ss_sinr);
                        if (!strncmp(mode,"duplicate",9)) field(&array,"ssRsrq",DBUS_TYPE_INT32,&ss_rsrq);
                    }
                    field(&array, "Serial", DBUS_TYPE_STRING, &status);
                }
                if (!dbus_message_iter_close_container(&outer, &array)) return RETURN_ERROR;
            }
            if (!reply || !dbus_connection_send(bus, reply, NULL)) return RETURN_ERROR;
            dbus_connection_flush(bus);
            dbus_message_unref(reply);
            dbus_message_unref(incoming);
        }
    }
    return 0;
}

static int negative_policy(void)
{
    DBusConnection *bus = connect_bus();
    DBusError error = DBUS_ERROR_INIT;
    DBusMessage *call = dbus_message_new_method_call("org.ofono", "/ril_0",
        "org.ofono.NetworkRegistration", "SetProperty");
    dbus_message_set_auto_start(call, FALSE);
    DBusMessage *reply = dbus_connection_send_with_reply_and_block(bus, call, 400, &error);
    int denied = !reply && dbus_error_has_name(&error, DBUS_ERROR_ACCESS_DENIED);
    if (reply) dbus_message_unref(reply);
    dbus_message_unref(call);
    dbus_error_free(&error);
    dbus_connection_close(bus);
    dbus_connection_unref(bus);
    return denied ? 0 : RETURN_ERROR;
}

static int http(const char *mode, const char *expect)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return 1;
    struct timeval deadline = {2, 0};
    if (setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&deadline,sizeof(deadline)) ||
        setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&deadline,sizeof(deadline))) return 1;
    struct sockaddr_in addr = {.sin_family=AF_INET, .sin_port=htons(17681),
                               .sin_addr.s_addr=htonl(INADDR_LOOPBACK)};
    if (connect(fd, (struct sockaddr *)&addr, sizeof(addr))) return strcmp(mode,"stop") != 0;
    if (!strcmp(mode,"stop")) return 1;
    const char *q = BASE AUTH "\r\n";
    if (!strcmp(mode,"auth")) q = BASE "\r\n";
    else if (!strcmp(mode,"origin")) q = BASE AUTH "Origin: http://127.0.0.1\r\n\r\n";
    else if (!strcmp(mode,"duplicate")) q = BASE AUTH AUTH "\r\n";
    else if (!strcmp(mode,"forged")) q = "GET /v1/cellular HTTP/1.1\r\nHost: invalid\r\n" AUTH "\r\n";
    else if (!strcmp(mode,"post")) q = "POST /v1/cellular HTTP/1.1\r\nHost: 127.0.0.1:17681\r\n" AUTH "\r\n";
    else if (!strcmp(mode,"body")) q = BASE AUTH "Content-Length: 1\r\n\r\nx";
    else if (!strcmp(mode,"slow")) q = "GET ";
    else if (!strcmp(mode,"quit")) { close(fd); return 0; }
    if (send(fd,q,strlen(q),MSG_NOSIGNAL) != (ssize_t)strlen(q)) return 1;
    char line[1200];
    size_t len = 0;
    ssize_t n;
    while ((n = recv(fd,line+len,sizeof(line)-1-len,0)) > 0) len += (size_t)n;
    close(fd);
    line[len] = 0;
    if (n < 0 || !strstr(line,expect) || !strstr(line,"Cache-Control: no-store") || strstr(line,"Serial")) {
        fprintf(stderr,"fixture HTTP failure(%s): %s\n",mode,line);
        return 1;
    }
    if (!strcmp(mode,"get"))
        puts(strstr(line,"HTTP/1.1 200") ? "HTTP_OK" : "HTTP_ERROR");
    return 0;
}

static int burst(void)
{
    pid_t ids[12];
    for (unsigned i=0; i<12; ++i) {
        ids[i] = fork();
        if (ids[i] < 0) return 1;
        if (!ids[i]) _exit(http("get","\"nrArfcn\":721824"));
    }
    int code;
    for (unsigned i=0; i<12; ++i)
        if (waitpid(ids[i],&code,0) != ids[i] || !WIFEXITED(code) || WEXITSTATUS(code)) return 1;
    return 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && !strcmp(argv[1],"poweroff")) {
        sync();
        return reboot(RB_POWER_OFF) != 0;
    }
    if (argc > 2 && !strcmp(argv[1],"as-user")) {
        if (setgroups(0,NULL) || setgid(290) || setuid(290)) return RETURN_ERROR;
        execv(argv[2],argv+2);
        return RETURN_ERROR;
    }
    if (argc == 2 && !strcmp(argv[1],"loopback")) {
        int fd = socket(AF_INET,SOCK_DGRAM,0);
        struct ifreq req = {.ifr_name="lo"};
        if (fd < 0 || ioctl(fd,SIOCGIFFLAGS,&req)) return 1;
        req.ifr_flags |= IFF_UP;
        int result = ioctl(fd,SIOCSIFFLAGS,&req);
        close(fd);
        return result != 0;
    }
    if (argc == 2 && !strcmp(argv[1],"burst")) return burst();
    if (argc == 2 && !strcmp(argv[1],"deny-method")) return negative_policy();
    if (argc == 2 && !strcmp(argv[1],"ofono")) return fixture_service();
    if (argc == 3) return http(argv[1],argv[2]);
    return RETURN_ERROR;
}
