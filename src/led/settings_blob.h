// settings_blob.h -- what the lights were doing, as stored in flash (NVS, namespace "viz"), and the checks applied when
// reading it back. Pure logic (no Arduino), so the native tests can feed it corrupt data.
//
// Per strip: which slot it shows, whether it is on, and its white light. One brightness for all strips.
//
// Version 2, key "set2", 2 + 4 * NUM_STRIPS bytes:
//   [0] version  [1] brightness 0..100  [2..5] on (0/1, per strip)  [6..9] active slot (per strip)
//   [10..17] white light colour temperature, 16-bit little-endian per strip (0 = off)
// Version 1, key "set", 6 bytes, was one value for all strips: [0] version  [1] active slot  [2] brightness
//   [3] on  [4..5] white (little-endian). It is still read, once, so a board keeps its brightness, power and white
//   light across the upgrade; the old active slot number meant something else and is not carried over.
//
// Do not change this layout without a new version and key: see test_settings_blob, which pins the exact bytes.

#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include "led/strip_config.h"
#include "pattern/slot_store.h"

#define WHITE_MIN_K 2000   // deep warm (candle-like)
#define WHITE_MAX_K 6500   // cool daylight

#define SETTINGS_BLOB_VERSION 2
#define SETTINGS_BLOB_BYTES   (2 + 4 * NUM_STRIPS)
#define SETTINGS_V1_VERSION   1
#define SETTINGS_V1_BYTES     6

struct LightSettings {
    uint8_t  brightness;            // 0..100, shared by all strips
    uint8_t  on[NUM_STRIPS];        // 0 or 1
    uint8_t  active[NUM_STRIPS];    // slot each strip shows (0..NUM_SLOTS-1; whether it is filled is checked at load)
    uint16_t whiteK[NUM_STRIPS];    // 0 = no white light, else WHITE_MIN_K..WHITE_MAX_K
};

static inline LightSettings settings_defaults() {
    LightSettings s;
    memset(&s, 0, sizeof(s));
    s.brightness = 100;
    for (int i = 0; i < NUM_STRIPS; i++) { s.on[i] = 1; s.active[i] = DEFAULT_SLOT; }
    return s;
}

// Puts every field in range. Flash can hold anything, and a bad field should fall back to its default,
// not stop the board from restoring the other fields.
static inline LightSettings settings_sanitized(LightSettings s) {
    if (s.brightness > 100) s.brightness = 100;
    for (int i = 0; i < NUM_STRIPS; i++) {
        s.on[i] = s.on[i] ? 1 : 0;
        if (s.active[i] >= NUM_SLOTS) s.active[i] = DEFAULT_SLOT;
        if (s.whiteK[i] != 0 && (s.whiteK[i] < WHITE_MIN_K || s.whiteK[i] > WHITE_MAX_K)) s.whiteK[i] = 0;
    }
    return s;
}

// Writes the version 2 blob into `out` (SETTINGS_BLOB_BYTES) and returns its length.
static inline size_t settings_blob_encode(const LightSettings &in, uint8_t *out) {
    const LightSettings s = settings_sanitized(in);
    out[0] = SETTINGS_BLOB_VERSION;
    out[1] = s.brightness;
    for (int i = 0; i < NUM_STRIPS; i++) {
        out[2 + i] = s.on[i];
        out[2 + NUM_STRIPS + i] = s.active[i];
        out[2 + 2 * NUM_STRIPS + 2 * i]     = (uint8_t)(s.whiteK[i] & 0xFF);
        out[2 + 2 * NUM_STRIPS + 2 * i + 1] = (uint8_t)(s.whiteK[i] >> 8);
    }
    return SETTINGS_BLOB_BYTES;
}

// Reads a version 2 blob. False (and *out untouched) if it is not exactly that; otherwise *out is filled and in range.
static inline bool settings_blob_decode(const uint8_t *blob, size_t len, LightSettings *out) {
    if (!blob || len != SETTINGS_BLOB_BYTES || blob[0] != SETTINGS_BLOB_VERSION) return false;
    LightSettings s;
    memset(&s, 0, sizeof(s));
    s.brightness = blob[1];
    for (int i = 0; i < NUM_STRIPS; i++) {
        s.on[i] = blob[2 + i];
        s.active[i] = blob[2 + NUM_STRIPS + i];
        s.whiteK[i] = (uint16_t)(blob[2 + 2 * NUM_STRIPS + 2 * i] | (blob[2 + 2 * NUM_STRIPS + 2 * i + 1] << 8));
    }
    *out = settings_sanitized(s);
    return true;
}

// Reads the old single-value blob (version 1) and applies it to every strip. The strips show the default pattern.
static inline bool settings_blob_decode_v1(const uint8_t *blob, size_t len, LightSettings *out) {
    if (!blob || len != SETTINGS_V1_BYTES || blob[0] != SETTINGS_V1_VERSION) return false;
    LightSettings s = settings_defaults();
    s.brightness = blob[2];
    const uint16_t white = (uint16_t)(blob[4] | (blob[5] << 8));
    for (int i = 0; i < NUM_STRIPS; i++) { s.on[i] = blob[3]; s.whiteK[i] = white; }
    *out = settings_sanitized(s);
    return true;
}
