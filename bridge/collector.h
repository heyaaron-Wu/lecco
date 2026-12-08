#ifndef LECCO_CELLULAR_COLLECTOR_H
#define LECCO_CELLULAR_COLLECTOR_H

#include <stdbool.h>
#include <stdint.h>
#include "thermal.h"

enum result_code {
    OK, BUSY, STALE, TIMEOUT, AUTH, UNAVAILABLE, SCHEMA, SOURCE_CHANGED,
    INTERNAL, NOT_AVAILABLE
};

enum registration { REG_UNKNOWN, REGISTERED, ROAMING, UNREGISTERED, SEARCHING, DENIED };
enum technology { TECH_UNKNOWN, NR, LTE, UMTS, GSM };
enum nr_signal_metric { NR_SS_RSRP, NR_SS_RSRQ, NR_SS_SINR, NR_SIGNAL_COUNT };

struct snapshot {
    enum result_code code, cell_code;
    enum registration registration;
    enum technology technology;
    uint32_t arfcn, nci, tac, pci;
    int32_t nr_signal_raw[NR_SIGNAL_COUNT];
    unsigned nr_signal_present;
    uint8_t relative_strength_pct;
    bool has_relative_strength, has_pci;
    struct thermal_snapshot thermal;
};

int64_t monotonic_ms(void);
void collect_loop(int fd);

#endif
