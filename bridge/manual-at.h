#ifndef LECCO_MANUAL_AT_H
#define LECCO_MANUAL_AT_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>
#define MANUAL_AT_REPLY_CAP 1024
#define MANUAL_AT_PRIVATE_BODY_CAP (MANUAL_AT_REPLY_CAP * 8 + 384)
#define MANUAL_AT_COMMAND_CAP 81
#define MANUAL_AT_REQUEST_CAP 33
enum manual_at_id {
    MANUAL_CESQ, MANUAL_CEREG, MANUAL_C5GREG, MANUAL_CGMR, MANUAL_CSQ,
    MANUAL_CGMI, MANUAL_CGMM, MANUAL_CFUN, MANUAL_CPIN, MANUAL_COPS, MANUAL_AT_COUNT, MANUAL_CUSTOM
};
enum manual_at_status { MANUAL_OK, MANUAL_MODEM_ERROR, MANUAL_BUSY, MANUAL_TIMEOUT, MANUAL_STATE_UNKNOWN, MANUAL_UNAVAILABLE, MANUAL_DISABLED, MANUAL_DUPLICATE, MANUAL_RESTRICTED };
struct manual_at {
    int fd;
    pid_t worker;
    int64_t deadline;
    int elapsed_ms;
    enum manual_at_id id;
    enum manual_at_status status;
    char raw[MANUAL_AT_REPLY_CAP];
    char command[MANUAL_AT_COMMAND_CAP];
    char request_id[MANUAL_AT_REQUEST_CAP];
    char seen[32][MANUAL_AT_REQUEST_CAP];
    unsigned seen_next;
    bool modem_text;
    bool enabled;
    bool uncertain;
};
const char *manual_at_id_name(enum manual_at_id id);
bool manual_at_id_parse(const char *path, enum manual_at_id *out);
void manual_at_init(struct manual_at *state, bool enabled);
int manual_at_start(struct manual_at *state, enum manual_at_id id, int64_t now);
bool manual_at_path(const char *path, char request_id[MANUAL_AT_REQUEST_CAP],
                    char command[MANUAL_AT_COMMAND_CAP]);
int manual_at_custom(struct manual_at *state, const char *request_id, const char *command, int64_t now);
bool manual_at_poll(struct manual_at *state, int64_t now, short events);
const char *manual_at_status_name(enum manual_at_status status);
int manual_at_json(const struct manual_at *state, char *out, size_t cap);
int manual_at_private_json(const struct manual_at *state, char *out, size_t cap);
void manual_at_erase(void *data, size_t length);
void manual_at_stop(struct manual_at *state);
#endif
