#define _GNU_SOURCE
#include "collector.h"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/vfs.h>
#include <unistd.h>

#ifndef LECCO_TEST_THERMAL_ROOT
#define LECCO_THERMAL_ROOT "/sys/class/thermal"
#define REQUIRE_SYSFS
#else
#define LECCO_THERMAL_ROOT LECCO_TEST_THERMAL_ROOT
#endif

#define THERMAL_INTERVAL_MS 30000
#define SCAN_LIMIT 128

const char *const thermal_zone_names[THERMAL_ZONE_COUNT] = {
    "soc-thmzone", "nrcp-thmzone", "pa5g-thmzone"
};

static enum thermal_state read_text(int dir, const char *path, char *text, size_t cap)
{
    int fd = openat(dir, path, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW);
    if (fd < 0)
        return errno == EACCES || errno == EPERM ? THERMAL_PERMISSION : THERMAL_MISSING;
    struct stat attributes;
    ssize_t length = fstat(fd, &attributes) == 0 && S_ISREG(attributes.st_mode) ?
        read(fd, text, cap) : -1;
    close(fd);
    if (length <= 0 || (size_t)length >= cap || memchr(text, '\0', (size_t)length))
        return THERMAL_INVALID;
    if (text[length - 1] == '\n') --length;
    if (length == 0) return THERMAL_INVALID;
    text[length] = '\0';
    return THERMAL_CURRENT;
}

static bool zone_directory(const char *name)
{
    const char *prefix = "thermal_zone";
    if (strncmp(name, prefix, strlen(prefix)) != 0) return false;
    size_t index = strlen(prefix);
    if (!name[index]) return false;
    for (; name[index]; ++index) if (name[index] < '0' || name[index] > '9') return false;
    return true;
}

static struct thermal_zone read_temperature(int dir)
{
    char text[32];
    enum thermal_state state = read_text(dir, "temp", text, sizeof(text));
    if (state != THERMAL_CURRENT) return (struct thermal_zone){.state = state};
    const char *p = text + (text[0] == '-');
    if (!*p || p[strspn(p, "0123456789")])
        return (struct thermal_zone){.state = THERMAL_INVALID};
    errno = 0;
    long value = strtol(text, NULL, 10);
    if (errno == ERANGE || value < -40000 || value > 150000)
        return (struct thermal_zone){.state = THERMAL_INVALID};
    return (struct thermal_zone){THERMAL_CURRENT, (int32_t)value};
}

static void set_all(struct thermal_snapshot *sample, enum thermal_state state)
{
    for (unsigned i = 0; i < THERMAL_ZONE_COUNT; ++i)
        sample->zones[i] = (struct thermal_zone){.state = state};
}

void refresh_thermal(struct thermal_snapshot *sample, int64_t deadline)
{
    int64_t now = monotonic_ms();
    if (sample->sampled_ms && now >= sample->sampled_ms &&
        now - sample->sampled_ms < THERMAL_INTERVAL_MS) return;
    *sample = (struct thermal_snapshot){.sampled_ms = now};
    DIR *root = opendir(LECCO_THERMAL_ROOT);
    if (!root) {
        if (errno == EACCES || errno == EPERM) set_all(sample, THERMAL_PERMISSION);
        return;
    }
#ifdef REQUIRE_SYSFS
    struct statfs filesystem;
    if (fstatfs(dirfd(root), &filesystem) < 0 || filesystem.f_type != 0x62656572L) {
        closedir(root);
        return;
    }
#endif
    bool seen[THERMAL_ZONE_COUNT] = {false};
    unsigned entries = 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(root);
        if (!entry) {
            if (errno) set_all(sample, THERMAL_MISSING);
            break;
        }
        if (++entries > SCAN_LIMIT || monotonic_ms() >= deadline) {
            set_all(sample, THERMAL_TIMEOUT);
            break;
        }
        if (!zone_directory(entry->d_name)) continue;
        /* The kernel exposes class entries as symlinks to real sysfs zones.
         * Attribute names are fixed; there is no caller-supplied path. */
        int zone = openat(dirfd(root), entry->d_name, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
        if (zone < 0) continue;
        char type[32];
        if (read_text(zone, "type", type, sizeof(type)) == THERMAL_CURRENT) {
            for (unsigned i = 0; i < THERMAL_ZONE_COUNT; ++i) {
                if (strcmp(type, thermal_zone_names[i]) != 0) continue;
                sample->zones[i] = seen[i] ? (struct thermal_zone){.state = THERMAL_AMBIGUOUS} :
                    read_temperature(zone);
                seen[i] = true;
                break;
            }
        }
        close(zone);
    }
    closedir(root);
    if (monotonic_ms() >= deadline) set_all(sample, THERMAL_TIMEOUT);
}
