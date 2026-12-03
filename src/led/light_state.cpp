#include <Arduino.h>
#include <Preferences.h>
#include <math.h>
#include "led/light_state.h"
#include "led/strip_mask.h"
#include "pattern/slot_store.h"

// ---------------------------------------------------------------- White light
// WS2812B LEDs have no white chip: "white" is red + green + blue mixed, and the mix sets how
// warm or cool it looks. The web UI's slider picks a colour temperature in kelvin; while one is
// active the render task fills that strip with the colour and skips its pattern. Choosing a
// pattern or a colour for a strip (POST /api/select) clears it.
static_assert(NUM_STRIPS == 4, "the initialisers below list one value per strip");
volatile uint16_t g_whiteK[NUM_STRIPS] = { 0, 0, 0, 0 };   // 0 = off, else colour temperature; set by POST /api/white

// Colour temperature -> RGB (Tanner Helland's blackbody approximation).
// Keep in step with whiteRGB() in data/www/presets.js and server/public/presets.js (the web
// versions return screen values; this one additionally gamma-decodes for the LEDs, see below).
CRGB kelvinToRGB(uint16_t kelvin) {
    const float t = (float)kelvin / 100.0f;
    float r, g, b;
    if (t <= 66.0f) {
        r = 255.0f;
        g = 99.4708025861f * logf(t) - 161.1195681661f;
    } else {
        r = 329.698727446f * powf(t - 60.0f, -0.1332047592f);
        g = 288.1221695283f * powf(t - 60.0f, -0.0755148492f);
    }
    if (t >= 66.0f)      b = 255.0f;
    else if (t <= 19.0f) b = 0.0f;
    else                 b = 138.5177312231f * logf(t - 10.0f) - 305.0447927307f;
    // The formula above gives screen (sRGB) values, which is what the web page's swatch shows.
    // A monitor applies a ~2.2 gamma curve to those values, but WS2812B LEDs emit light in
    // direct proportion to the value (linear PWM). Decode the gamma here so the LEDs give off
    // the same ratio of red:green:blue light that the screen shows; otherwise green and blue
    // come out too strong and the white looks cooler than the swatch.
    auto to8 = [](float v) -> uint8_t {
        v = v < 0.0f ? 0.0f : (v > 255.0f ? 255.0f : v);
        return (uint8_t)(255.0f * powf(v / 255.0f, 2.2f) + 0.5f);
    };
    return CRGB(to8(r), to8(g), to8(b));
}

volatile uint8_t  g_brightnessPct = 100;   // set by POST /api/brightness
volatile bool     g_stripOn[NUM_STRIPS] = { true, true, true, true };   // set by POST /api/power

// ---------------------------------------------------------------- Saved settings (NVS)
// What the lights were doing: each strip's pattern, power and white light, and the brightness. Restored at
// boot so a reboot or power cut comes back as it was. The byte layout, and the checks applied when reading it
// back, are in settings_blob.h (unit tested). Written only after the values have stopped changing for
// SETTINGS_SAVE_DELAY_MS, because the brightness slider sends many updates a second and flash has a limited
// number of write cycles.
#define SETTINGS_SAVE_DELAY_MS   3000

static uint8_t g_lastSaved[SETTINGS_BLOB_BYTES] = {};   // what is in flash now (all zero = nothing saved yet)

static LightSettings currentSettings() {
    LightSettings c = settings_defaults();
    c.brightness = g_brightnessPct;
    for (int s = 0; s < NUM_STRIPS; s++) {
        c.on[s] = g_stripOn[s] ? 1 : 0;
        c.active[s] = ram_store_activeSlot(s);
        c.whiteK[s] = g_whiteK[s];
    }
    return c;
}

void settingsLoad() {
    Preferences pr;
    if (!pr.begin("viz", true)) return;
    LightSettings v;
    bool have = false;
    uint8_t blob[SETTINGS_BLOB_BYTES];
    const size_t len = pr.getBytesLength("set2");
    if (len == SETTINGS_BLOB_BYTES && pr.getBytes("set2", blob, sizeof(blob)) == sizeof(blob) &&
        settings_blob_decode(blob, sizeof(blob), &v)) {
        have = true;
        memcpy(g_lastSaved, blob, sizeof(blob));
    } else if (len == 0) {
        // Nothing in the new format yet: carry over what the first firmware saved (key "set"), if anything.
        // g_lastSaved stays empty, so the autosave below writes the new format a few seconds after boot.
        uint8_t old[SETTINGS_V1_BYTES];
        have = pr.getBytesLength("set") == sizeof(old) && pr.getBytes("set", old, sizeof(old)) == sizeof(old) &&
               settings_blob_decode_v1(old, sizeof(old), &v);
    }
    pr.end();
    if (!have) return;

    g_brightnessPct = v.brightness;
    for (int s = 0; s < NUM_STRIPS; s++) {
        g_stripOn[s] = v.on[s] != 0;
        g_whiteK[s] = v.whiteK[s];
        ram_store_activate((uint8_t)(1u << s), v.active[s]);   // ignored if that slot is empty
    }
}

// Called from the network task. Saves once the settings differ from flash and have been steady.
void settingsAutosave() {
    static uint8_t pending[SETTINGS_BLOB_BYTES] = {};
    static uint32_t changedMs = 0;
    uint8_t now[SETTINGS_BLOB_BYTES];
    settings_blob_encode(currentSettings(), now);
    if (memcmp(now, pending, sizeof(now)) != 0) { memcpy(pending, now, sizeof(now)); changedMs = millis(); return; }
    if (memcmp(now, g_lastSaved, sizeof(now)) == 0) return;
    if (millis() - changedMs < SETTINGS_SAVE_DELAY_MS) return;
    Preferences pr;
    if (pr.begin("viz", false)) {
        if (pr.putBytes("set2", now, sizeof(now)) == sizeof(now)) memcpy(g_lastSaved, now, sizeof(now));
        pr.end();
    }
}
