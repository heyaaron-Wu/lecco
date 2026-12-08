#define _GNU_SOURCE
#include "../collector.h"
#include "../manual-at.h"

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <inttypes.h>
#include <net/if.h>
#include <poll.h>
#include <pwd.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/ioctl.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/signalfd.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define PORT 17681
#define HOST "127.0.0.1:17681"
#define USB_DEVICE "usb0"
#define TRIAL_USER "lecco-bridge"
#define WIRE_SCHEMA "LECCO-CELLULAR-BRIDGE-1"
#define REQUEST "GET /v1/cellular HTTP/1.1"
#define CLIENTS 12
#define HEADER_BYTES 2048
#define HEADER_MS 250
#define FETCH_MS 900
#define REFRESH_MS 5000
#define FRESH_WAIT_MS 120
#define RETRY_MS 1000
#define MAX_AGE_MS 15000
#define WRITE_MS 200
#define TOKEN_LENGTH 64

struct cache {
    struct snapshot snapshot;
    int fd;
    pid_t worker;
    int64_t started, deadline, next, sampled;
};

enum state { EMPTY, REQUESTING, WAITING, WRITING };
struct client {
    int fd;
    enum state state;
    int64_t deadline;
    size_t len, offset;
    char input[HEADER_BYTES + 1], output[3072];
    char *private_output;
    bool manual, wants_private;
};

static volatile sig_atomic_t stopping;

int64_t monotonic_ms(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) < 0) _exit(1);
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

static void stop_signal(int sig)
{
    (void)sig;
    stopping = 1;
}

static const char *code_name(enum result_code code)
{
    static const char *const names[] = {
        "CURRENT", "BUSY", "STALE", "TIMEOUT", "AUTH", "UNAVAILABLE",
        "SCHEMA", "SOURCE_CHANGED", "INTERNAL", "NOT_AVAILABLE"
    };
    return (unsigned)code < sizeof(names) / sizeof(names[0]) ? names[code] : "INTERNAL";
}

static void reap(struct cache *cache)
{
    if (cache->worker > 0) {
        pid_t done = waitpid(cache->worker, NULL, WNOHANG);
        if (done == cache->worker || (done < 0 && errno == ECHILD)) cache->worker = 0;
    }
}

static void detach_worker(struct cache *cache)
{
    if (cache->fd >= 0) close(cache->fd);
    cache->fd = -1;
    if (cache->worker > 0) kill(cache->worker, SIGKILL);
    reap(cache);
}

static bool stop_worker(struct cache *cache)
{
    detach_worker(cache);
    int64_t deadline = monotonic_ms() + 100;
    while (cache->worker && monotonic_ms() < deadline) {
        (void)poll(NULL, 0, 5);
        reap(cache);
    }
    return !cache->worker;
}

static bool ensure_worker(struct cache *cache)
{
    if (cache->fd >= 0) return true;
    reap(cache);
    if (cache->worker) return false;
    int pair[2];
    if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, pair) < 0) return false;
    pid_t parent = getpid(), pid = fork();
    if (!pid) {
        if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent) _exit(1);
        /* The worker inherits no HTTP sockets or token file handles. */
        for (int fd = 3; fd < 64; ++fd) if (fd != pair[1]) close(fd);
        collect_loop(pair[1]);
        _exit(0);
    }
    close(pair[1]);
    if (pid < 0) { close(pair[0]); return false; }
    cache->worker = pid;
    cache->fd = pair[0];
    return true;
}

static void set_failure(struct cache *cache, int64_t now, enum result_code code)
{
    cache->snapshot = (struct snapshot){.code = code};
    cache->deadline = cache->sampled = 0;
    cache->next = now + RETRY_MS;
}

static void start_sample(struct cache *cache, int64_t now)
{
    if (cache->deadline || now < cache->next) return;
    if (!ensure_worker(cache)) { set_failure(cache, now, UNAVAILABLE); return; }
    int64_t deadline = now + FETCH_MS;
    if (send(cache->fd, &deadline, sizeof(deadline), MSG_DONTWAIT | MSG_NOSIGNAL) != sizeof(deadline)) {
        detach_worker(cache);
        set_failure(cache, now, UNAVAILABLE);
        return;
    }
    cache->started = now;
    cache->deadline = deadline;
}

static void inspect_worker(struct cache *cache, int64_t now, short events)
{
    if (!cache->deadline) return;
    if (now < cache->deadline && (events & POLLIN)) {
        struct snapshot snapshot;
        if (recv(cache->fd, &snapshot, sizeof(snapshot), MSG_DONTWAIT) == sizeof(snapshot)) {
            cache->deadline = 0;
            cache->snapshot = snapshot;
            cache->sampled = snapshot.code == OK ? cache->started : 0;
            cache->next = now + (snapshot.code == OK ? REFRESH_MS : RETRY_MS);
            return;
        }
    }
    if (now >= cache->deadline || events & (POLLERR | POLLHUP | POLLNVAL)) {
        detach_worker(cache);
        set_failure(cache, now, now >= cache->deadline ? TIMEOUT : UNAVAILABLE);
    }
}

static void finish_exited_worker(struct cache *cache, int64_t now)
{
    reap(cache);
    if (cache->worker || cache->fd < 0) return;
    // A result can arrive after poll reports SIGCHLD but before we reap the worker.
    // Drain only the existing nonblocking result socket within the original deadline.
    inspect_worker(cache, now, POLLIN);
    if (cache->fd >= 0) close(cache->fd);
    cache->fd = -1;
    if (cache->deadline) set_failure(cache, now, UNAVAILABLE);
}

static bool read_token(const char *path, char token[TOKEN_LENGTH])
{
    int fd = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (fd < 0) return false;
    struct stat meta;
    bool safe = fstat(fd, &meta) == 0 && S_ISREG(meta.st_mode) && meta.st_nlink == 1 &&
                meta.st_uid == geteuid() && (meta.st_mode & 07777) == 0600 &&
                (meta.st_size == 64 || meta.st_size == 65);
    char raw[66];
    ssize_t count = safe ? read(fd, raw, sizeof(raw)) : -1;
    close(fd);
    if (count != 64 && (count != 65 || raw[64] != '\n')) return false;
    for (int i = 0; i < TOKEN_LENGTH; ++i)
        if (!((raw[i] >= '0' && raw[i] <= '9') || (raw[i] >= 'a' && raw[i] <= 'f'))) return false;
    memcpy(token, raw, TOKEN_LENGTH);
    return true;
}

/* Fixed-length comparison. Neither the credential nor the request is logged. */
static bool authorized(const char *value, const char token[TOKEN_LENGTH])
{
    if (strlen(value) != TOKEN_LENGTH + 7 || strncmp(value, "Bearer ", 7) != 0) return false;
    volatile unsigned diff = 0;
    for (int i = 0; i < TOKEN_LENGTH; ++i) diff |= (unsigned char)(value[7+i] ^ token[i]);
    return diff == 0;
}

static unsigned check_request(struct client *c, const char *token, const char *expected_host, enum manual_at_id *manual_id, char key[MANUAL_AT_REQUEST_CAP], char command[MANUAL_AT_COMMAND_CAP])
{
    /* All line breaks are CRLF and header values are printable ASCII. */
    for (size_t i = 0; i < c->len; ++i) {
        unsigned char ch = c->input[i];
        if (ch == '\r' && i + 1 < c->len && c->input[i+1] == '\n') { ++i; continue; }
        if (ch < 32 || ch > 126) return 400;
    }
    char *line = c->input, *next = strstr(line, "\r\n");
    *next = 0;
    bool cellular = strcmp(line, REQUEST) == 0;
    if (!cellular) {
        char path[224], exact[256];
        enum manual_at_id parsed=MANUAL_CUSTOM;
        if (sscanf(line, "POST %223s", path) != 1) return 400;
        if (!manual_at_id_parse(path, &parsed) && !manual_at_path(path,key,command)) return 400;
        snprintf(exact, sizeof(exact), "POST %s HTTP/1.1", path);
        if (strcmp(line, exact) != 0) return 400;
        *manual_id = parsed;
    }
    bool host = false, auth = false, auth_seen = false, length = false;
    for (line = next+2; *line != '\r'; line = next+2) {
        next = strstr(line, "\r\n");
        if (!next) return 400;
        *next = 0;
        char *sep = strchr(line, ':');
        if (!sep || sep == line) return 400;
        for (char *p = line; p < sep; ++p)
            if (!((*p >= 'a' && *p <= 'z') || (*p >= 'A' && *p <= 'Z') ||
                  (*p >= '0' && *p <= '9') || *p == '-')) return 400;
        *sep = 0;
        char *value = sep+1;
        while (*value == ' ') ++value;
        if (!strcasecmp(line, "Host")) {
            if (host || strcmp(value, expected_host) != 0) return 400;
            host = true;
        } else if (!strcasecmp(line, "Authorization")) {
            if (auth_seen) return 400;
            auth_seen = true;
            auth = authorized(value, token);
        } else if (!strcasecmp(line, "Content-Length")) {
            if (length || strcmp(value, "0") != 0) return 400;
            length = true;
        } else if (!strcasecmp(line, "X-Lecco-AT-Response")) {
            if (cellular || c->wants_private || strcmp(value, "private-v1") != 0) return 400;
            c->wants_private = true;
        } else if (!strcasecmp(line, "Transfer-Encoding") || !strcasecmp(line, "Forwarded") ||
                   !strncasecmp(line, "X-Forwarded-", 12) || !strcasecmp(line, "Origin") ||
                   !strcasecmp(line, "Expect")) {
            return 400;
        }
    }
    if (!cellular && !length) return 400;
    return !host ? 400 : auth ? 200 : 401;
}

static void respond(struct client *c, unsigned status, const char *body, int64_t now)
{
    const char *phrase = status == 200 ? "OK" : status == 503 ? "Service Unavailable" :
                         status == 401 ? "Unauthorized" : status == 408 ? "Request Timeout" : "Bad Request";
    size_t capacity = c->private_output ? MANUAL_AT_PRIVATE_BODY_CAP + 256 : sizeof(c->output);
    char *output = c->private_output ? c->private_output : c->output;
    int len = snprintf(output, capacity,
                       "HTTP/1.1 %u %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n"
                       "Connection: close\r\nContent-Length: %zu\r\n\r\n%s", status, phrase, strlen(body), body);
    if (len < 0 || (size_t)len >= capacity) abort();
    c->len = (size_t)len;
    c->offset = 0;
    c->deadline = now + WRITE_MS;
    c->state = WRITING;
}

static void respond_error(struct client *c, unsigned status, const char *code, int64_t now)
{
    char body[112];
    snprintf(body, sizeof(body), "{\"schema\":\"" WIRE_SCHEMA "\",\"error\":{\"code\":\"%s\"}}", code);
    respond(c, status, body, now);
}

/* Optional addition to the existing radio envelope. Never emit stale
 * values or a zero for a missing, denied or ambiguous zone. */
static void format_thermal(char out[420], const struct thermal_snapshot *sample, int64_t now)
{
    static const char *const states[] = {
        "UNAVAILABLE", "CURRENT", "PERMISSION", "SCHEMA", "AMBIGUOUS", "TIMEOUT"
    };
    out[0] = '\0';
    if (sample->sampled_ms <= 0 || now < sample->sampled_ms) return;
    int64_t age = now - sample->sampled_ms;
    if (age > THERMAL_MAX_AGE_MS) {
        snprintf(out, 420, ",\"thermal\":{\"source\":\"LINUX_THERMAL_SYSFS\",\"unit\":\"mC\","
                 "\"state\":\"STALE\"}");
        return;
    }
    char zones[THERMAL_ZONE_COUNT][84];
    for (unsigned i = 0; i < THERMAL_ZONE_COUNT; ++i) {
        const struct thermal_zone *zone = &sample->zones[i];
        if (zone->state == THERMAL_CURRENT)
            snprintf(zones[i], sizeof(zones[i]), "\"%s\":{\"state\":\"CURRENT\",\"value\":%" PRId32 "}",
                     thermal_zone_names[i], zone->milli_celsius);
        else {
            const char *state = (unsigned)zone->state < sizeof(states) / sizeof(states[0]) ?
                states[zone->state] : "SCHEMA";
            snprintf(zones[i], sizeof(zones[i]), "\"%s\":{\"state\":\"%s\"}", thermal_zone_names[i], state);
        }
    }
    snprintf(out, 420, ",\"thermal\":{\"source\":\"LINUX_THERMAL_SYSFS\",\"unit\":\"mC\","
             "\"readAgeMs\":%" PRId64 ",\"zones\":{%s,%s,%s}}", age, zones[0], zones[1], zones[2]);
}

static void format_nr_raw(char out[106], const struct snapshot *s)
{
    out[0] = '\0';
    if (!s->nr_signal_present) return;
    char fields[NR_SIGNAL_COUNT][12];
    for (unsigned i = 0; i < NR_SIGNAL_COUNT; i++) {
        if (s->nr_signal_present & (1U << i))
            snprintf(fields[i], sizeof(fields[i]), "%" PRId32, s->nr_signal_raw[i]);
        else strcpy(fields[i], "null");
    }
    snprintf(out, 106, ",\"signalRaw\":{\"ssRsrp\":%s,\"ssRsrq\":%s,\"ssSinr\":%s}",
             fields[NR_SS_RSRP], fields[NR_SS_RSRQ], fields[NR_SS_SINR]);
}

static void respond_cache(struct client *c, struct cache *cache, int64_t now)
{
    static const char *const reg[] = {"unknown", "registered", "roaming", "unregistered", "searching", "denied"};
    static const char *const tech[] = {"UNKNOWN", "NR", "LTE", "UMTS", "GSM"};
    const struct snapshot *s = &cache->snapshot;
    int64_t age = now - cache->sampled;
    if (s->code == OK && age >= 0 && age <= MAX_AGE_MS) {
        char cell[234] = "null", thermal[420], relative[110] = "", body[900];
        if (s->cell_code == OK) {
            char pci[17] = "", signal[106];
            if (s->has_pci) snprintf(pci, sizeof(pci), ",\"pci\":%" PRIu32, s->pci);
            format_nr_raw(signal, s);
            snprintf(cell, sizeof(cell), "{\"technology\":\"NR\",\"nrArfcn\":%" PRIu32
                    ",\"nCellId\":%" PRIu32 ",\"tac\":%" PRIu32 "%s%s}", s->arfcn, s->nci, s->tac, pci, signal);
        }
        if (s->has_relative_strength && (s->registration == REGISTERED || s->registration == ROAMING)) {
            snprintf(relative, sizeof(relative), ",\"relativeSignal\":{\"source\":\"OFONO_NETWORK_REGISTRATION_STRENGTH\","
                     "\"unit\":\"PERCENT\",\"value\":%u}", (unsigned)s->relative_strength_pct);
        }
        format_thermal(thermal, &s->thermal, now);
        snprintf(body, sizeof(body), "{\"schema\":\"" WIRE_SCHEMA "\",\"source\":\"OFONO_SYSTEM_BUS\","
                 "\"readAgeMs\":%" PRId64 ",\"data\":{\"registration\":\"%s\",\"technology\":\"%s\","
                 "\"servingCell\":%s,\"cellState\":\"%s\"%s}%s}", age, reg[s->registration], tech[s->technology],
                 cell, code_name(s->cell_code == AUTH ? UNAVAILABLE : s->cell_code), relative, thermal);
        respond(c, 200, body, now);
    } else {
        respond_error(c, 503, code_name(s->code == OK ? STALE : s->code), now);
    }
}

static void close_client(struct client *c)
{
    if (c->private_output) {
        manual_at_erase(c->private_output, MANUAL_AT_PRIVATE_BODY_CAP + 256);
        free(c->private_output);
        c->private_output = NULL;
    }
    close(c->fd);
    c->state = EMPTY;
    c->fd = -1;
    c->manual = false;
    c->wants_private = false;
}

static void receive_client(struct client *c, struct cache *cache, struct manual_at *manual,
                           const char *token, const char *expected_host, int64_t now)
{
    ssize_t bytes = recv(c->fd, c->input + c->len, HEADER_BYTES - c->len, 0);
    if (bytes <= 0) {
        if (bytes == 0 || (errno != EAGAIN && errno != EINTR)) close_client(c);
        return;
    }
    if (memchr(c->input + c->len, 0, (size_t)bytes)) {
        respond_error(c, 400, "BAD_REQUEST", now);
        return;
    }
    c->len += (size_t)bytes;
    c->input[c->len] = 0;
    char *end = strstr(c->input, "\r\n\r\n");
    if (!end || end+4 != c->input + c->len) {
        if (end || c->len == HEADER_BYTES) respond_error(c, 400, "BAD_REQUEST", now);
        return;
    }
    enum manual_at_id manual_id = MANUAL_AT_COUNT;
    char key[MANUAL_AT_REQUEST_CAP]={0}, command[MANUAL_AT_COMMAND_CAP]={0};
    unsigned status = check_request(c, token, expected_host, &manual_id, key, command);
    if (status != 200) {
        respond_error(c, status, status == 401 ? "AUTH" : "BAD_REQUEST", now);
        return;
    }
    if (manual_id != MANUAL_AT_COUNT) {
        const bool custom=manual_id==MANUAL_CUSTOM;
        int status=custom?manual_at_custom(manual,key,command,now):manual_at_start(manual,manual_id,now);
        if (status >= 0) {
            struct manual_at refusal = {.id = manual_id, .status = status, .elapsed_ms = -1};
            if(custom)memcpy(refusal.request_id,key,sizeof(key));
            char body[3072];
            if (manual_at_json(&refusal, body, sizeof(body)) < 0) respond_error(c, 503, "UNAVAILABLE", now);
            else respond(c, 200, body, now);
        } else {
            c->manual = true;
            c->state = WAITING;
            c->deadline = manual->deadline;
        }
        return;
    }
    start_sample(cache, now);
    bool current = cache->snapshot.code == OK && now - cache->sampled <= MAX_AGE_MS;
    if (!cache->deadline || (current && now - cache->sampled < REFRESH_MS)) {
        respond_cache(c, cache, now);
    } else {
        c->state = WAITING;
        c->deadline = current && now + FRESH_WAIT_MS < cache->deadline ?
                      now + FRESH_WAIT_MS : cache->deadline;
    }
}

static void handle_client(struct client *c, struct cache *cache, struct manual_at *manual,
                          const char *token, const char *expected_host, int64_t now, short events)
{
    if (c->state == EMPTY) return;
    if (events & (POLLERR | POLLNVAL)) { close_client(c); return; }
    if (c->state == REQUESTING) {
        if (now >= c->deadline) respond_error(c, 408, "TIMEOUT", now);
        else if (events & POLLIN) receive_client(c, cache, manual, token, expected_host, now);
        else if (events & POLLHUP) close_client(c);
    }
    if (c->state == WAITING && !c->manual && (!cache->deadline || now >= c->deadline)) {
        respond_cache(c, cache, now);
    }
    if (c->state == WRITING) {
        if (now >= c->deadline) { close_client(c); return; }
        const char *output = c->private_output ? c->private_output : c->output;
        ssize_t bytes = send(c->fd, output + c->offset, c->len - c->offset, MSG_NOSIGNAL);
        if (bytes > 0) c->offset += (size_t)bytes;
        if (c->offset == c->len || (bytes < 0 && errno != EAGAIN && errno != EINTR)) close_client(c);
    }
}

static void accept_clients(int listener, struct client *clients, struct in_addr allowed_peer, int64_t now)
{
    for (unsigned i = 0; i < CLIENTS; ++i) {
        if (clients[i].state != EMPTY) continue;
        struct sockaddr_in peer = {0};
        socklen_t size = sizeof(peer);
        int fd = accept4(listener, (struct sockaddr *)&peer, &size, SOCK_NONBLOCK | SOCK_CLOEXEC);
        if (fd < 0) return;
        if (size != sizeof(peer) || peer.sin_family != AF_INET ||
            peer.sin_addr.s_addr != allowed_peer.s_addr) {
            close(fd);
            continue;
        }
        clients[i].fd = fd;
        clients[i].state = REQUESTING;
        clients[i].len = 0;
        clients[i].deadline = now + HEADER_MS;
    }
}

static int serve(int listener, const char *token, const char *expected_host,
                 struct in_addr allowed_peer, int seconds, bool manual_enabled)
{
    if (listen(listener, CLIENTS)) {
        close(listener);
        fputs("LISTENER_UNAVAILABLE\n", stderr);
        return 1;
    }
    sigset_t child_signals;
    sigemptyset(&child_signals);
    sigaddset(&child_signals, SIGCHLD);
    int child_events = sigprocmask(SIG_BLOCK, &child_signals, NULL) == 0 ?
                       signalfd(-1, &child_signals, SFD_CLOEXEC | SFD_NONBLOCK) : -1;
    if (child_events < 0) { close(listener); return 1; }
    struct cache cache = {.snapshot.code = BUSY, .fd = -1};
    struct manual_at manual; manual_at_init(&manual, manual_enabled);
    struct client clients[CLIENTS] = {0};
    int64_t until = monotonic_ms() + seconds * 1000;
    int result = 0;
    while (!stopping) {
        int64_t now = monotonic_ms(), soon = until;
        if (now >= until) break;
        struct pollfd fds[CLIENTS + 4] = {
            {-1, POLLIN, 0}, {cache.deadline ? cache.fd : -1, POLLIN, 0}, {child_events, POLLIN, 0},
            {manual.worker > 0 ? manual.fd : -1, POLLIN, 0}
        };
        if (cache.deadline && cache.deadline < soon) soon = cache.deadline;
        for (unsigned i = 0; i < CLIENTS; ++i) {
            struct client *c = &clients[i];
            if (c->state == EMPTY) fds[0].fd = listener;
            else if (c->deadline < soon) soon = c->deadline;
            fds[i+4].fd = c->state == EMPTY || c->state == WAITING ? -1 : c->fd;
            fds[i+4].events = c->state == WRITING ? POLLOUT : POLLIN;
        }
        if (manual.deadline && manual.deadline < soon) soon = manual.deadline;
        if (poll(fds, CLIENTS+4, soon > now ? (int)(soon-now) : 0) < 0) {
            if (errno == EINTR) continue;
            result = 1;
            break;
        }
        now = monotonic_ms();
        if (now >= until || stopping) break;
        inspect_worker(&cache, now, fds[1].revents);
        bool manual_done = manual_at_poll(&manual, now, fds[3].revents);
        if (fds[2].revents & POLLIN) {
            struct signalfd_siginfo event;
            while (read(child_events, &event, sizeof(event)) == sizeof(event)) {}
            finish_exited_worker(&cache, now);
        }
        if (manual_done) {
            for (unsigned i = 0; i < CLIENTS; ++i)
                if (clients[i].state == WAITING && clients[i].manual) {
                    struct client *client = &clients[i];
                    char body[MANUAL_AT_PRIVATE_BODY_CAP];
                    int size = client->wants_private ?
                        manual_at_private_json(&manual, body, sizeof(body)) :
                        manual_at_json(&manual, body, sizeof(body));
                    if (size >= 0 && client->wants_private)
                        client->private_output = malloc(MANUAL_AT_PRIVATE_BODY_CAP + 256);
                    if (size < 0 || (client->wants_private && !client->private_output))
                        respond_error(client, 503, "UNAVAILABLE", now);
                    else respond(client, 200, body, now);
                    manual_at_erase(body, sizeof(body));
                    client->manual = false;
                }
            manual_at_erase(manual.raw, sizeof(manual.raw));
            manual_at_erase(manual.command, sizeof(manual.command));
        }
        for (unsigned i = 0; i < CLIENTS; ++i)
            handle_client(&clients[i], &cache, &manual, token, expected_host, now,
                          fds[i+4].revents);
        if (fds[0].revents & POLLIN) accept_clients(listener, clients, allowed_peer, now);
    }
    for (unsigned i = 0; i < CLIENTS; ++i)
        if (clients[i].state != EMPTY) close_client(&clients[i]);
    close(listener);
    close(child_events);
    if (!stop_worker(&cache)) {
        fputs("COLLECTOR_REAP_INCOMPLETE\n", stderr);
        return 1;
    }
    manual_at_stop(&manual);
    return result;
}

static int probe(void)
{
    struct cache cache = {.snapshot.code = BUSY, .fd = -1};
    int64_t now = monotonic_ms();
    start_sample(&cache, now);
    while (cache.deadline && !stopping) {
        int64_t remaining = cache.deadline - monotonic_ms();
        struct pollfd p = {cache.fd, POLLIN, 0};
        if (remaining > 0 && poll(&p, 1, (int)remaining) < 0 && errno != EINTR) {
            set_failure(&cache, monotonic_ms(), UNAVAILABLE);
            break;
        }
        inspect_worker(&cache, monotonic_ms(), p.revents);
    }
    if (!stop_worker(&cache)) {
        puts("INTERNAL");
        return 1;
    }
    enum result_code code = cache.snapshot.code;
    if (code == OK && (cache.snapshot.registration == REGISTERED || cache.snapshot.registration == ROAMING) &&
        cache.snapshot.technology == NR) code = cache.snapshot.cell_code;
    puts(code_name(code));
    return code == OK ? 0 : 1;
}

static bool nonroot(void)
{
    return getuid() && geteuid() && getgid() && getegid();
}

static bool drop_trial_user(void)
{
    struct passwd *account = getpwnam(TRIAL_USER);
    if (!account || !account->pw_uid || !account->pw_gid) return false;
    uid_t uid = account->pw_uid, real_uid, effective_uid, saved_uid;
    gid_t gid = account->pw_gid, real_gid, effective_gid, saved_gid;
    return prctl(PR_SET_KEEPCAPS, 0, 0, 0, 0) == 0 &&
           setgroups(0, NULL) == 0 && setresgid(gid, gid, gid) == 0 &&
           setresuid(uid, uid, uid) == 0 && getgroups(0, NULL) == 0 &&
           getresuid(&real_uid, &effective_uid, &saved_uid) == 0 &&
           getresgid(&real_gid, &effective_gid, &saved_gid) == 0 &&
           real_uid == uid && effective_uid == uid && saved_uid == uid &&
           real_gid == gid && effective_gid == gid && saved_gid == gid;
}

static bool usb_addresses_match(int fd, struct in_addr local, struct in_addr peer)
{
    struct ifreq req = {.ifr_name = USB_DEVICE};
    if (ioctl(fd, SIOCGIFFLAGS, &req) || !(req.ifr_flags & IFF_UP) ||
        req.ifr_flags & IFF_LOOPBACK || ioctl(fd, SIOCGIFADDR, &req) ||
        req.ifr_addr.sa_family != AF_INET) return false;
    struct sockaddr_in configured;
    memcpy(&configured, &req.ifr_addr, sizeof(configured));
    if (local.s_addr != configured.sin_addr.s_addr || ioctl(fd, SIOCGIFNETMASK, &req)) return false;
    memcpy(&configured, &req.ifr_netmask, sizeof(configured));
    uint32_t address = ntohl(local.s_addr), other = ntohl(peer.s_addr);
    uint32_t mask = ntohl(configured.sin_addr.s_addr), host = other & ~mask;
    bool private_address = (address >> 24) == 10 || (address >> 20) == 0xac1 || (address >> 16) == 0xc0a8;
    return private_address && mask && address != other && (address & mask) == (other & mask) &&
           host != 0 && host != ~mask;
}

static int bind_listener(struct in_addr local, const char *device, struct in_addr peer)
{
    int fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
    int one = 1;
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_port = htons(PORT), .sin_addr = local};
    if ((device && (!usb_addresses_match(fd, local, peer) ||
                    setsockopt(fd, SOL_SOCKET, SO_BINDTODEVICE, device, strlen(device) + 1))) ||
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one)) ||
        bind(fd, (struct sockaddr *)&addr, sizeof(addr))) {
        close(fd);
        return -1;
    }
    return fd;
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "--version") == 0) {
        puts("Lecco Cellular Bridge 1.3.1 Terminal USB HTTP");
        return 0;
    }
    bool manual_enabled = argc > 1 && !strcmp(argv[argc-1], "--manual-at");
    int base_argc = argc - (manual_enabled ? 1 : 0);
    bool usb = base_argc == 6 && strcmp(argv[1], "--serve-usb") == 0;
    bool probe_user = argc == 2 && strcmp(argv[1], "--probe-user") == 0;
    if (!usb && !probe_user && !nonroot()) {
        fputs("NON_ROOT_REQUIRED\n", stderr);
        return 1;
    }
    /* Keep inherited resource use bounded on the appliance and on exec. */
    const struct rlimit descriptors = {64, 64}, no_core = {0, 0};
    if (setrlimit(RLIMIT_NOFILE, &descriptors) || setrlimit(RLIMIT_CORE, &no_core) ||
        prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return 1;
    struct sigaction action = {.sa_handler = stop_signal};
    sigemptyset(&action.sa_mask);
    if (sigaction(SIGTERM, &action, NULL) || sigaction(SIGINT, &action, NULL)) return 1;
    if (argc == 2 && strcmp(argv[1], "--probe") == 0) return probe();
    if (probe_user) {
        if (getuid() != 0 || !drop_trial_user()) return 1;
        return probe();
    }
    if (usb || (base_argc == 4 && strcmp(argv[1], "--serve") == 0)) {
        char token[TOKEN_LENGTH], *end;
        char host[INET_ADDRSTRLEN + 7] = HOST;
        struct in_addr local = {.s_addr = htonl(INADDR_LOOPBACK)}, peer = local;
        long seconds = strtol(argv[3], &end, 10);
        if (*end || seconds < 1 || seconds > 900 ||
            (usb && (getuid() != 0 || inet_pton(AF_INET, argv[4], &local) != 1 ||
                     inet_pton(AF_INET, argv[5], &peer) != 1))) {
            fputs("INVALID_TRIAL_CONFIGURATION\n", stderr);
            return 1;
        }
        if (usb) {
            if (!inet_ntop(AF_INET, &local, host, sizeof(host))) return 1;
            size_t len = strlen(host);
            snprintf(host + len, sizeof(host) - len, ":%d", PORT);
        }
        int listener = bind_listener(local, usb ? USB_DEVICE : NULL, peer);
        if (listener < 0) { fputs("LISTENER_UNAVAILABLE\n", stderr); return 1; }
        if ((usb && !drop_trial_user()) || !nonroot() || !read_token(argv[2], token)) {
            close(listener);
            fputs("INVALID_TRIAL_CONFIGURATION\n", stderr);
            return 1;
        }
        return serve(listener, token, host, peer, (int)seconds, manual_enabled);
    }
    fputs("Usage: lecco-cellular-bridge --version | --probe | --probe-user | "
          "--serve TOKENFILE SECONDS [--manual-at] | --serve-usb TOKENFILE SECONDS LOCAL_IPV4 OPENWRT_USB_IPV4 [--manual-at]\n", stderr);
    return 1;
}
