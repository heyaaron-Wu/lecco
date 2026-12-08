#define main bridge_entrypoint
#include "../usb-http/bridge.c"
#undef main

static void check(bool condition)
{
    if (!condition) {
        fputs("EXITED_WORKER_FAIL\n", stderr);
        exit(1);
    }
}

static void result_after_poll(bool writes, bool expired)
{
    int channel[2];
    int64_t start = monotonic_ms();
    const struct snapshot result = {.code = OK, .technology = NR, .arfcn = 721824};
    check(socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, channel) == 0);
    if (writes) check(send(channel[1], &result, sizeof result, 0) == sizeof result);
    check(close(channel[1]) == 0);
    struct cache test = {.fd = channel[0], .started = start, .deadline = start + FETCH_MS};

    finish_exited_worker(&test, expired ? test.deadline : start + 1);
    check(test.fd == -1 && test.deadline == 0);
    if (writes && !expired) {
        check(test.snapshot.code == OK && test.sampled == start && test.snapshot.arfcn == result.arfcn);
    } else {
        check(test.sampled == 0 && test.snapshot.code == (expired ? TIMEOUT : UNAVAILABLE));
    }
}

int main(void)
{
    result_after_poll(true, false);
    result_after_poll(false, false);
    result_after_poll(true, true);
    puts("EXITED_WORKER_PASS");
    return 0;
}
