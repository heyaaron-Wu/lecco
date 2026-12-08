#ifndef LECCO_BRIDGE_THERMAL_H
#define LECCO_BRIDGE_THERMAL_H

#include <stdint.h>

#define THERMAL_ZONE_COUNT 3
#define THERMAL_MAX_AGE_MS 45000

enum thermal_state { THERMAL_MISSING, THERMAL_CURRENT, THERMAL_PERMISSION,
                     THERMAL_INVALID, THERMAL_AMBIGUOUS, THERMAL_TIMEOUT };

struct thermal_zone {
    enum thermal_state state;
    int32_t milli_celsius;
};

struct thermal_snapshot {
    int64_t sampled_ms;
    struct thermal_zone zones[THERMAL_ZONE_COUNT];
};

extern const char *const thermal_zone_names[THERMAL_ZONE_COUNT];
void refresh_thermal(struct thermal_snapshot *sample, int64_t deadline);

#endif
