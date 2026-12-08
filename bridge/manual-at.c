#define _GNU_SOURCE
#include "manual-at.h"
#include <dbus/dbus.h>
#include <ctype.h>
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define MANUAL_AT_MS 3000
#define DBUS_PATH "/var/run/dbus/system_bus_socket"
#define MODEM_PATH "/ril_0"

static const struct {
    const char *id;
    const char *command;
    const char *prefix;
} profiles[MANUAL_AT_COUNT] = {
    [MANUAL_CESQ] = {"cesq", "AT+CESQ", "+CESQ:"},
    [MANUAL_CEREG] = {"cereg", "AT+CEREG?", "+CEREG:"},
    [MANUAL_C5GREG] = {"c5greg", "AT+C5GREG?", "+C5GREG:"},
    [MANUAL_CGMR] = {"cgmr", "AT+CGMR", "+CGMR:"},
    [MANUAL_CSQ] = {"csq", "AT+CSQ", "+CSQ:"},
    [MANUAL_CGMI] = {"cgmi", "AT+CGMI", "+CGMI:"},
    [MANUAL_CGMM] = {"cgmm", "AT+CGMM", "+CGMM:"},
    [MANUAL_CFUN] = {"cfun", "AT+CFUN?", "+CFUN:"},
    [MANUAL_CPIN] = {"cpin", "AT+CPIN?", "+CPIN:"},
    [MANUAL_COPS] = {"cops", "AT+COPS?", "+COPS:"},
};

struct manual_reply {
    enum manual_at_status status;
    bool modem_text;
    char raw[MANUAL_AT_REPLY_CAP];
};

static bool has_long_digits(const char *s)
{
    unsigned run = 0;
    for (; *s; ++s) { if (*s >= '0' && *s <= '9') { if (++run >= 7) return true; } else run = 0; }
    return false;
}

const char *manual_at_id_name(enum manual_at_id id) { return (unsigned)id < MANUAL_AT_COUNT ? profiles[id].id : "unknown"; }
const char *manual_at_status_name(enum manual_at_status s)
{
    static const char *const out[] = {"OK", "MODEM_ERROR", "BUSY", "TIMEOUT", "STATE_UNKNOWN", "UNAVAILABLE",
        "DISABLED", "DUPLICATE", "RESTRICTED"};
    return (unsigned)s < sizeof(out)/sizeof(*out) ? out[s] : "STATE_UNKNOWN";
}
bool manual_at_id_parse(const char *path, enum manual_at_id *out)
{
    if (!path || strncmp(path, "/v1/diagnostics/", 16)) return false;
    path += 16;
    for (unsigned i = 0; i < MANUAL_AT_COUNT; ++i)
        if (!strcmp(path, profiles[i].id)) { *out = (enum manual_at_id)i; return true; }
    return false;
}
static bool blocked_name(const char *name, const char *suffix)
{
    static const char *const system[] = {"SHELL","EXEC","SYSTEM","ADB","USB","DEBUGPORT","DIAG",
        "FLASH","FOTA","RESET","SHUTDOWN","NVWRITE","REBOOT","DOWNLOAD"};
    static const char *const actions[] = {"CMGS","CMGW","CMSS","CMGD","CUSD","CRSM","CSIM","CGLA","EGMR"};
    for (size_t i=0; i<sizeof(system)/sizeof(*system); i++) if(strstr(name,system[i])) return true;
    for (size_t i=0; i<sizeof(actions)/sizeof(*actions); i++) if(!strcmp(name,actions[i])) return true;
    return suffix[0]=='=' && strcmp(suffix,"=?") &&
        (!strcmp(name,"CPIN") || !strcmp(name,"CFUN") || !strcmp(name,"CGSN"));
}

static bool token_char(unsigned char c, bool quoted)
{
    return (c>='A'&&c<='Z') || (c>='a'&&c<='z') || (c>='0'&&c<='9') ||
        strchr("._:+/-",c)!=NULL || (quoted && (c==' ' || c=='@'));
}

static bool command_valid(const char *command)
{
    size_t len = strlen(command);
    if (len >= MANUAL_AT_COMMAND_CAP) return false;
    if (!strcmp(command,"AT") || !strcmp(command,"ATI")) return true;
    if (strncmp(command,"AT+",3) || command[3]<'A' || command[3]>'Z') return false;
    const char *p=command+3;
    while ((*p>='A'&&*p<='Z') || (*p>='0'&&*p<='9') || *p=='_') p++;
    size_t name_len=(size_t)(p-(command+3));
    if (name_len>31) return false;
    char name[32]={0};
    memcpy(name,command+3,name_len);
    if(blocked_name(name,p)) return false;
    if(!*p || !strcmp(p,"?") || !strcmp(p,"=?")) return true;
    if(*p++!='=') return false;
    bool nonempty=false;
    for (;;) {
        if(*p=='"'){
            nonempty=true;
            p++;
            while(*p && *p!='"' && token_char((unsigned char)*p,true)) p++;
            if(*p!='"')return false;
            p++;
        }else{
            while(*p&&token_char((unsigned char)*p,false)){
                if (isalnum((unsigned char)*p)) nonempty=true;
                p++;
            }
        }
        if(!*p)return nonempty;
        if(*p++!=',')return false;
    }
}

static int hex_digit(unsigned char c)
{
    if(c>='0'&&c<='9') return c-'0';
    if(c>='a'&&c<='f') return c-'a'+10;
    return -1;
}

bool manual_at_path(const char *path, char request_id[MANUAL_AT_REQUEST_CAP],
                    char command[MANUAL_AT_COMMAND_CAP])
{
    static const char prefix[]="/v1/terminal/";
    if(!path||strncmp(path,prefix,sizeof(prefix)-1))return false;
    const char *rest=path+sizeof(prefix)-1;
    const size_t len=strlen(rest), key=MANUAL_AT_REQUEST_CAP-1;
    if(len<key+5||rest[key]!='/'||rest[key+1]!='1'||rest[key+2]!='/')return false;
    for(size_t i=0;i<key;i++)if(hex_digit((unsigned char)rest[i])<0)return false;
    const char *encoded=rest+key+3;
    const size_t size=strlen(encoded);
    if(size%2||size/2>=MANUAL_AT_COMMAND_CAP)return false;
    for(size_t i=0;i<size/2;i++){
        int hi=hex_digit((unsigned char)encoded[2*i]),lo=hex_digit((unsigned char)encoded[2*i+1]);
        if(hi<0||lo<0||hi*16+lo<32||hi*16+lo>126)return false;
        command[i]=(char)(hi*16+lo);
    }
    command[size/2]=0;
    if(!command_valid(command))return false;
    memcpy(request_id,rest,key);
    request_id[key]=0;
    return true;
}

void manual_at_init(struct manual_at *s, bool enabled)
{
    *s = (struct manual_at){.fd = -1, .worker = -1, .elapsed_ms = -1, .enabled = enabled, .status = MANUAL_DISABLED};
}

static bool dbus_owner(DBusConnection *bus, char owner[128])
{
    DBusMessage *m = dbus_message_new_method_call("org.freedesktop.DBus", "/org/freedesktop/DBus",
                                                   "org.freedesktop.DBus", "GetNameOwner");
    if (!m) return false;
    const char *name = "org.ofono";
    bool ok = dbus_message_append_args(m, DBUS_TYPE_STRING, &name, DBUS_TYPE_INVALID);
    DBusError e = DBUS_ERROR_INIT;
    DBusMessage *r = ok ? dbus_connection_send_with_reply_and_block(bus, m, MANUAL_AT_MS, &e) : NULL;
    const char *value = NULL;
    ok = r && dbus_message_get_args(r, &e, DBUS_TYPE_STRING, &value, DBUS_TYPE_INVALID) && value && value[0] == ':' &&
         strlen(value) < 128 && dbus_validate_bus_name(value, NULL);
    if (ok) strcpy(owner, value);
    if (r) dbus_message_unref(r); dbus_message_unref(m); dbus_error_free(&e);
    return ok;
}

static enum manual_at_status terminal_status(const char *text)
{
    const char *end = text + strlen(text);
    while (end > text && isspace((unsigned char)end[-1])) --end;
    const char *line = end;
    while (line > text && line[-1] != '\n' && line[-1] != '\r') --line;
    while (line < end && (*line == ' ' || *line == '\t')) ++line;
    size_t size = (size_t)(end - line);
    if (size == 2 && !memcmp(line, "OK", 2)) return MANUAL_OK;
    if ((size == 5 && !memcmp(line, "ERROR", 5)) ||
        (size > 11 && (!memcmp(line, "+CME ERROR:", 11) || !memcmp(line, "+CMS ERROR:", 11))))
        return MANUAL_MODEM_ERROR;
    return MANUAL_STATE_UNKNOWN;
}

static enum manual_at_status child_query(const char *cmd, struct manual_reply *reply)
{
    DBusError e = DBUS_ERROR_INIT;
    DBusConnection *bus = dbus_connection_open_private("unix:path=" DBUS_PATH, &e);
    if (!bus || !dbus_bus_register(bus, &e)) {
        if (bus) { dbus_connection_close(bus); dbus_connection_unref(bus); }
        dbus_error_free(&e);
        return MANUAL_UNAVAILABLE;
    }
    char owner[128];
    if (!dbus_owner(bus, owner)) { dbus_connection_close(bus); dbus_connection_unref(bus); dbus_error_free(&e); return MANUAL_UNAVAILABLE; }
    DBusMessage *m = dbus_message_new_method_call(owner, MODEM_PATH, "org.ofono.Modem", "SendAtcmd");

    if (!m || !dbus_message_append_args(m, DBUS_TYPE_STRING, &cmd, DBUS_TYPE_INVALID)) {
        if (m) dbus_message_unref(m); dbus_connection_close(bus); dbus_connection_unref(bus); dbus_error_free(&e); return MANUAL_UNAVAILABLE;
    }
    dbus_message_set_auto_start(m, FALSE);
    DBusMessage *r = dbus_connection_send_with_reply_and_block(bus, m, MANUAL_AT_MS, &e);
    enum manual_at_status result = MANUAL_STATE_UNKNOWN;
    const char *text = NULL;
    if (!r) result = dbus_error_has_name(&e, DBUS_ERROR_TIMEOUT) || dbus_error_has_name(&e, DBUS_ERROR_NO_REPLY) ? MANUAL_TIMEOUT : MANUAL_STATE_UNKNOWN;
    else {
        const char *sender = dbus_message_get_sender(r);
        if (sender && !strcmp(sender, owner) && dbus_message_has_signature(r,"s") &&
            dbus_message_get_args(r, &e, DBUS_TYPE_STRING, &text, DBUS_TYPE_INVALID) &&
            text && strlen(text) < MANUAL_AT_REPLY_CAP) {
            result = terminal_status(text);
            reply->modem_text = true;
            strcpy(reply->raw, text);
        }
        dbus_message_unref(r);
    }
    dbus_message_unref(m); dbus_connection_close(bus); dbus_connection_unref(bus); dbus_error_free(&e); return result;
}

static int start_manual(struct manual_at *s, enum manual_at_id id, const char *request_id, const char *command, int64_t now)
{
    if (!s->enabled) return MANUAL_DISABLED;
    if (s->uncertain) return MANUAL_STATE_UNKNOWN;
    if (s->worker > 0 || s->fd >= 0) return MANUAL_BUSY;
    if (request_id) {
        for(size_t i=0;i<sizeof(s->seen)/sizeof(*s->seen);i++)
            if(!strcmp(s->seen[i],request_id))return MANUAL_DUPLICATE;
    }
    int p[2];
    if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, p) < 0) return MANUAL_UNAVAILABLE;
    pid_t parent = getpid(), pid = fork();
    if (pid == 0) {
        if (getppid() != parent) _exit(1);
        for (int fd = 3; fd < 64; fd++) if (fd != p[1]) close(fd);
        struct manual_reply reply = {0};
        reply.status = child_query(command, &reply);
        send(p[1], &reply, sizeof(reply), MSG_NOSIGNAL);
        manual_at_erase(&reply, sizeof(reply));
        _exit(0);
    }
    close(p[1]);
    if (pid < 0) { close(p[0]); return MANUAL_UNAVAILABLE; }
    s->fd=p[0]; s->worker=pid; s->id=id; s->deadline=now+MANUAL_AT_MS; s->status=MANUAL_STATE_UNKNOWN;
    s->elapsed_ms = -1;
    s->raw[0] = 0;
    s->modem_text = false;
    s->request_id[0] = 0;
    if (request_id) {
        strcpy(s->request_id,request_id);
        strcpy(s->seen[s->seen_next],request_id);
        s->seen_next=(s->seen_next+1)%(sizeof(s->seen)/sizeof(*s->seen));
    }
    strcpy(s->command,command);
    return -1;
}

int manual_at_start(struct manual_at *s, enum manual_at_id id, int64_t now)
{
    if((unsigned)id>=MANUAL_AT_COUNT)return MANUAL_UNAVAILABLE;
    return start_manual(s,id,NULL,profiles[id].command,now);
}

int manual_at_custom(struct manual_at *s, const char *request_id, const char *command, int64_t now)
{
    if(!request_id || strlen(request_id)!=MANUAL_AT_REQUEST_CAP-1 || !command || !command_valid(command))
        return MANUAL_RESTRICTED;
    return start_manual(s,MANUAL_CUSTOM,request_id,command,now);
}

static void finish_worker(struct manual_at *s)
{
    if (s->worker > 0)
        while (waitpid(s->worker, NULL, 0) < 0 && errno == EINTR) {}
    if (s->fd >= 0) close(s->fd);
    s->fd = -1;
    s->worker = -1;
    s->deadline = 0;
}

bool manual_at_poll(struct manual_at *s, int64_t now, short events)
{
    if (s->worker <= 0) return false;
    int64_t observed_ms = now - (s->deadline - MANUAL_AT_MS);
    int elapsed_ms = observed_ms < 0 ? 0 : observed_ms > MANUAL_AT_MS ? MANUAL_AT_MS : (int)observed_ms;
    struct manual_reply reply;
    if (now < s->deadline && events&POLLIN && recv(s->fd,&reply,sizeof(reply),MSG_DONTWAIT)==sizeof(reply)) {
        s->status = (unsigned)reply.status <= MANUAL_DISABLED ? reply.status : MANUAL_STATE_UNKNOWN;
        s->modem_text = reply.modem_text;
        s->uncertain = s->status==MANUAL_STATE_UNKNOWN || s->status==MANUAL_TIMEOUT;
        memcpy(s->raw, reply.raw, sizeof(s->raw));
        manual_at_erase(&reply, sizeof(reply));
        s->raw[sizeof(s->raw)-1] = 0;
        s->elapsed_ms = elapsed_ms;
        finish_worker(s);
        return true;
    }
    if (now >= s->deadline || events&(POLLERR|POLLHUP|POLLNVAL)) {
        s->status = now >= s->deadline ? MANUAL_TIMEOUT : MANUAL_STATE_UNKNOWN;
        s->elapsed_ms = elapsed_ms;
        s->raw[0] = 0;
        s->uncertain = true;
        manual_at_stop(s);
        return true;
    }
    return false;
}
void manual_at_stop(struct manual_at *s)
{
    if (s->worker > 0) kill(s->worker, SIGKILL);
    finish_worker(s);
}

static void json_escape(const char *in,char *out,size_t cap){size_t n=0;for(;*in&&n+2<cap;in++){unsigned char c=(unsigned char)*in;if(c=='"'||c=='\\'){out[n++]='\\';out[n++]=c;}else if(c=='\n'){out[n++]='\\';out[n++]='n';}else if(c>=32&&c<127)out[n++]=(char)c;}out[n]=0;}

void manual_at_erase(void *data, size_t length)
{
    volatile unsigned char *bytes = data;
    while (length--) *bytes++ = 0;
}

static bool identity_text(const char *value, bool revision)
{
    size_t n=strlen(value);
    if (!n || n>96 || !isalnum((unsigned char)*value) || has_long_digits(value)) return false;
    unsigned digits = 0, hex_run = 0;
    bool letter = false;
    for (const unsigned char *p=(const unsigned char *)value; *p; ++p) {
        if (isdigit(*p)) digits++;
        else if (isalpha(*p)) letter = true;
        else if (!strchr("._+/ -",*p)) return false;
        hex_run = isxdigit(*p) ? hex_run + 1 : 0;
        if (digits >= 12 || hex_run >= 12) return false;
    }
    return letter && (!revision || digits > 0);
}

struct at_field {
    const char *value;
    size_t len;
    bool quoted;
};

static unsigned read_fields(const char *text, struct at_field fields[16])
{
    unsigned count = 0;
    const char *p = text;
    for (;;) {
        if (count == 16) return 0;
        while (*p == ' ' || *p == '\t') ++p;
        bool quoted = *p == '"';
        if (quoted) ++p;
        const char *start = p;
        if (quoted) {
            p = strchr(p, '"');
            if (!p) return 0;
        } else {
            while (*p && *p != ',') ++p;
        }
        const char *end = p;
        if (quoted) ++p;
        while (end > start && (end[-1] == ' ' || end[-1] == '\t')) --end;
        while (*p == ' ' || *p == '\t') ++p;
        if (*p && *p != ',') return 0;
        fields[count++] = (struct at_field){start, (size_t)(end - start), quoted};
        if (!*p) return count;
        ++p;
    }
}

static bool digits_only(struct at_field field, size_t min, size_t max)
{
    return !field.quoted && field.len >= min && field.len <= max &&
           strspn(field.value, "0123456789") == field.len;
}

static bool sanitize_fields(enum manual_at_id id, const char *text, char out[256])
{
    struct at_field fields[16];
    unsigned count = read_fields(text, fields);
    if (!count) return false;
    if (id == MANUAL_COPS) {
        if (!digits_only(fields[0], 1, 1)) return false;
        if (count == 1) return snprintf(out, 256, "%c", *fields[0].value) == 1;
        if ((count != 3 && count != 4) || !digits_only(fields[1], 1, 1) ||
            (!fields[2].quoted && !digits_only(fields[2], 1, 6)) ||
            (count == 4 && !digits_only(fields[3], 1, 2))) return false;
        int written = snprintf(out, 256, "%c,%c,\"[redacted]\"", *fields[0].value, *fields[1].value);
        if (count == 4) snprintf(out + written, 256 - written, ",%.*s", (int)fields[3].len, fields[3].value);
        return true;
    }

    bool registration = id == MANUAL_CEREG || id == MANUAL_C5GREG;
    size_t len = 0;
    for (unsigned i = 0; i < count; i++) {
        struct at_field field = fields[i];
        if (registration && (field.quoted || ((i == 2 || i == 3) && field.len))) {
            field.value = "\"[redacted]\"";
            field.len = strlen(field.value);
        } else if (!digits_only(field, registration && i >= 2 ? 0 : 1, 6)) {
            return false;
        }
        if (len + (i != 0) + field.len >= 256) return false;
        if (i != 0) out[len++] = ',';
        memcpy(out + len, field.value, field.len);
        len += field.len;
    }
    out[len] = 0;
    return true;
}

static bool cpin_status(const char *value)
{
    static const char *const statuses[] = {
        "READY", "SIM PIN", "SIM PUK", "SIM PIN2", "SIM PUK2",
        "PH-SIM PIN", "PH-SIM PUK", "PH-FSIM PIN", "PH-FSIM PUK",
        "PH-NET PIN", "PH-NET PUK", "PH-NETSUB PIN", "PH-NETSUB PUK",
        "PH-SP PIN", "PH-SP PUK", "PH-CORP PIN", "PH-CORP PUK",
    };
    for (size_t i = 0; i < sizeof(statuses) / sizeof(*statuses); i++)
        if (!strcmp(value, statuses[i])) return true;
    return false;
}

static bool normalize_line(enum manual_at_id id, enum manual_at_status status,
                           const char *line, bool have_identity, char safe[256])
{
    if (!strcmp(line, "OK") || !strcmp(line, "ERROR")) {
        strcpy(safe, line);
        return true;
    }
    if (!strncmp(line, "+CME ERROR:", 11) || !strncmp(line, "+CMS ERROR:", 11)) {
        const char *number = line + 11;
        while (*number == ' ') ++number;
        if (!digits_only((struct at_field){number, strlen(number), false}, 1, 4)) return false;
        snprintf(safe, 256, "%.*s %s", 11, line, number);
        return true;
    }
    if (status != MANUAL_OK || !strcmp(line, profiles[id].command)) return false;
    const char *prefix = profiles[id].prefix;
    size_t plen = strlen(prefix);
    bool prefixed = !strncmp(line, prefix, plen);
    const char *value = prefixed ? line + plen : line;
    while (*value == ' ' || *value == '\t') ++value;
    if (id == MANUAL_CGMI || id == MANUAL_CGMM || id == MANUAL_CGMR) {
        if (have_identity || !identity_text(value, id == MANUAL_CGMR)) return false;
        snprintf(safe, 256, "%s %s", prefix, value);
        return true;
    }
    /* Some stacks put optional spacing before the response delimiter. */
    if (!prefixed && id == MANUAL_CSQ && !strncmp(line,"+CSQ",4)) {
        value=line+4;
        while(*value==' '||*value=='\t')value++;
        if(*value!=':')return false;
        value++;
        while(*value==' '||*value=='\t')value++;
        prefixed=true;
    }
    if (!prefixed) return false;
    if (id == MANUAL_CPIN) {
        if (!cpin_status(value)) return false;
        snprintf(safe, 256, "%s %s", prefix, value);
        return true;
    }
    char sanitized[256];
    if (!sanitize_fields(id, value, sanitized)) return false;
    int size = snprintf(safe, 256, "%s %s", prefix, sanitized);
    return size >= 0 && size < 256;
}

static bool sensitive_output(const char *line)
{
    static const char *const labels[]={"CCID","ICCID","IMSI","IMEI","CGSN","CIMI",
        "PASSWORD","PASSWD","TOKEN","SECRET","PIN:","PUK:"};
    for(size_t i=0;i<sizeof(labels)/sizeof(*labels);i++)if(strcasestr(line,labels[i]))return true;
    return has_long_digits(line);
}

static bool sensitive_query(const char *command)
{
    static const char *const ids[]={"CCID","ICCID","CIMI","CGSN","IMSI","IMEI","GSN"};
    for(size_t i=0;i<sizeof(ids)/sizeof(*ids);i++)if(strstr(command,ids[i]))return true;
    return false;
}

static bool safe_custom_line(const struct manual_at *s, const char *line, char out[256], bool *filtered)
{
    if(!strcmp(line,s->command))return false;
    const bool terminal = terminal_status(line)!=MANUAL_STATE_UNKNOWN;
    const bool sensitive_payload=sensitive_query(s->command)||strchr(s->command,'=');
    if(sensitive_output(line)||(!terminal && sensitive_payload)){
        strcpy(out,"[redacted]");
        *filtered=true;
        return true;
    }
    for(const unsigned char *p=(const unsigned char *)line;*p;p++)
        if(*p<32||*p>126){
            strcpy(out,"[redacted]");
            *filtered=true;
            return true;
        }
    strcpy(out,line);
    return true;
}

static int manual_at_masked_json(const struct manual_at *s, char *out, size_t cap, bool private)
{
    const bool custom=s->id==MANUAL_CUSTOM;
    if (!custom && (unsigned)s->id >= MANUAL_AT_COUNT) return -1;
    char clean[MANUAL_AT_REPLY_CAP]={0};
    const char *p=s->raw;
    char line[256];
    size_t pos=0;
    bool have_identity = false, has_data=false, filtered=false;
    while(*p&&pos+1<sizeof(clean)){
        size_t n=strcspn(p,"\r\n");
        const char *start=p;
        p+=n; while(*p=='\r'||*p=='\n')p++;
        while(n && (*start==' '||*start=='\t')){++start;--n;}
        while(n && (start[n-1]==' '||start[n-1]=='\t'))--n;
        if(!n)continue;
        if(n>=sizeof(line)){filtered=true;continue;}
        memcpy(line,start,n); line[n]=0;
        char safe[256]={0};
        if(custom){
            if(private && !strcmp(line,s->command))continue;
            if(private && terminal_status(line)==MANUAL_STATE_UNKNOWN){
                if(filtered)continue;
                strcpy(safe,"[redacted]");
                filtered=true;
            }else if(!safe_custom_line(s,line,safe,&filtered))continue;
        }else{
            if(!normalize_line(s->id,s->status,line,have_identity,safe)){filtered=true;continue;}
            if(!strncmp(safe,profiles[s->id].prefix,strlen(profiles[s->id].prefix)))have_identity=true;
        }
        if(terminal_status(safe)==MANUAL_STATE_UNKNOWN)has_data=true;
        size_t k=strlen(safe);
        if(pos+k+(pos!=0)>=sizeof(clean))break;
        if(pos)clean[pos++]='\n';
        memcpy(clean+pos,safe,k); pos+=k;
    }
    manual_at_erase(line, sizeof(line));
    char timing[24] = {0};
    if (s->elapsed_ms >= 0 && s->elapsed_ms <= MANUAL_AT_MS)
        snprintf(timing, sizeof(timing), ",\"elapsedMs\":%d", s->elapsed_ms);
    char esc[MANUAL_AT_REPLY_CAP*2];json_escape(clean,esc,sizeof(esc));
    const char *stage=s->modem_text?"MODEM":s->elapsed_ms>=0&&s->status!=MANUAL_UNAVAILABLE?"DISPATCH":"BRIDGE";
    const char *body_state=filtered?"FILTERED":has_data?"DATA":pos?"TERMINAL_ONLY":"EMPTY";
    if(custom){
        int n=snprintf(out,cap,"{\"schema\":\"LECCO-MANUAL-AT-2\",\"id\":\"%s\",\"status\":\"%s\",\"stage\":\"%s\",\"bodyState\":\"%s\"%s%s%s%s}",
            s->request_id,manual_at_status_name(s->status),stage,body_state,timing,esc[0]?",\"raw\":\"":"",esc,esc[0]?"\"":"");
        return n>=0&&(size_t)n<cap?n:-1;
    }
    int n=snprintf(out,cap,"{\"schema\":\"LECCO-MANUAL-AT-1\",\"id\":\"%s\",\"status\":\"%s\"%s%s%s%s}",
                   manual_at_id_name(s->id),manual_at_status_name(s->status),timing,esc[0]?",\"raw\":\"":"",esc,esc[0]?"\"":"");
    return n>=0&&(size_t)n<cap?n:-1;
}

int manual_at_json(const struct manual_at *s, char *out, size_t cap)
{
    return manual_at_masked_json(s, out, cap, false);
}

int manual_at_private_json(const struct manual_at *s, char *out, size_t cap)
{
    int n = manual_at_masked_json(s, out, cap, true);
    if (n < 0 || !s->modem_text || !s->raw[0] ||
        (s->status != MANUAL_OK && s->status != MANUAL_MODEM_ERROR && s->status != MANUAL_STATE_UNKNOWN)) return n;
    static const char prefix[] = ",\"privateRaw\":\"";
    static const char stage[] = ",\"stage\":\"MODEM\"";
    static const char hex[] = "0123456789abcdef";
    size_t offset = (size_t)n - 1;
    if (offset + sizeof(prefix) >= cap) return -1;
    memcpy(out + offset, prefix, sizeof(prefix) - 1);
    offset += sizeof(prefix) - 1;
    for (const unsigned char *p = (const unsigned char *)s->raw; *p; p++) {
        if (offset + sizeof(stage) + 8 >= cap) return -1;
        unsigned char ch = *p;
        if (ch == '"' || ch == '\\') {
            out[offset++] = '\\';
            out[offset++] = ch;
        } else if (ch < 32) {
            memcpy(out + offset, "\\u00", 4);
            offset += 4;
            out[offset++] = hex[ch >> 4];
            out[offset++] = hex[ch & 15];
        } else out[offset++] = ch;
    }
    out[offset++] = '"';
    if (s->id != MANUAL_CUSTOM) {
        memcpy(out + offset, stage, sizeof(stage) - 1);
        offset += sizeof(stage) - 1;
    }
    out[offset++] = '}';
    out[offset] = 0;
    return (int)offset;
}
