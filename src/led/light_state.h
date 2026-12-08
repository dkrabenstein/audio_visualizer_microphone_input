// light_state.h -- what the lights are doing, as set from the web UI: on/off and white light for each strip,
// and one brightness for all of them. (Which pattern each strip shows is in slot_store.h.)
// Written by the HTTP handlers (core 0), read by the render task (core 1). Each is a single volatile value,
// so no lock is needed. Also saved to flash and restored at boot (settingsLoad / settingsAutosave).

#pragma once
#include <stdint.h>
#include <FastLED.h>
#include "led/strip_config.h"
#include "led/settings_blob.h"   // WHITE_MIN_K / WHITE_MAX_K

extern volatile uint16_t g_whiteK[NUM_STRIPS];   // per strip: 0 = off, else colour temperature; set by POST /api/white
extern volatile bool     g_stripOn[NUM_STRIPS];  // per strip: set by POST /api/power
extern volatile uint8_t  g_brightnessPct;        // 0..100, the same for every strip; set by POST /api/brightness

CRGB kelvinToRGB(uint16_t kelvin);

void settingsLoad();       // restore the saved state; call after slot_store_begin()
void settingsAutosave();   // call regularly from the network task; writes flash once the values stop changing
