// strip_mask.h -- choosing which strips an API call applies to. Pure logic (no Arduino), so the native tests cover it.
//
// A "strip mask" is one bit per strip: bit 0 = strip 0 ... bit 3 = strip 3. The routes that change a strip
// (/api/select, /api/white, /api/power) take an optional `strip=0..3` parameter. Leaving it out means every strip,
// which is also what the page did before strips were independent, so an old page keeps working.

#pragma once
#include <stddef.h>
#include <stdint.h>
#include "led/strip_config.h"

#define ALL_STRIPS_MASK ((uint8_t)((1u << NUM_STRIPS) - 1))

// `s` is the text of the strip parameter, or null when the request had none.
// null -> every strip. "0".."3" (exactly one digit, no sign, space or leading zero) -> that strip.
// Anything else -> false and *out untouched, so a typo cannot silently switch every strip.
static inline bool parse_strip_mask(const char *s, uint8_t *out) {
    if (!s) { *out = ALL_STRIPS_MASK; return true; }
    if (s[0] < '0' || s[0] >= '0' + NUM_STRIPS || s[1] != '\0') return false;
    *out = (uint8_t)(1u << (s[0] - '0'));
    return true;
}

static inline bool strip_in_mask(uint8_t mask, int strip) {
    return strip >= 0 && strip < NUM_STRIPS && ((mask >> strip) & 1u);
}

// True, and *out set, if all NUM_STRIPS values are the same; false if they differ (the strips are "mixed").
// Used so /api/slots can keep reporting one `active` / `white` / `on` while every strip agrees.
template <typename T>
static inline bool strips_agree(const volatile T *v, T *out) {
    const T first = v[0];
    for (int s = 1; s < NUM_STRIPS; s++) if (v[s] != first) return false;
    *out = first;
    return true;
}
