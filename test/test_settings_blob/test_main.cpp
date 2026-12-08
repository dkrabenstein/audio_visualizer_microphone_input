// The saved light settings (src/led/settings_blob.h) and the slot layout they refer to.
#include <unity.h>
#include "led/settings_blob.h"

void setUp() {}
void tearDown() {}

static LightSettings sample() {
    LightSettings s = settings_defaults();
    s.brightness = 70;
    const uint8_t on[NUM_STRIPS]     = {1, 0, 1, 0};
    const uint8_t active[NUM_STRIPS] = {0, 4, 10, 15};
    const uint16_t white[NUM_STRIPS] = {0, 2000, 6500, 3300};
    for (int i = 0; i < NUM_STRIPS; i++) { s.on[i] = on[i]; s.active[i] = active[i]; s.whiteK[i] = white[i]; }
    return s;
}

void test_slot_layout() {
    TEST_ASSERT_EQUAL(16, NUM_SLOTS);
    TEST_ASSERT_EQUAL(0, STRIP_SLOT_FIRST);      // strips own slots 0..3
    TEST_ASSERT_EQUAL(4, NUM_STRIPS);
    TEST_ASSERT_EQUAL(4, PRESET_SLOT_FIRST);     // the seven presets are 4..10
    TEST_ASSERT_EQUAL(7, PRESET_SLOT_COUNT);
    TEST_ASSERT_EQUAL(4, DEFAULT_SLOT);          // audio_reactive
    TEST_ASSERT_TRUE(PRESET_SLOT_FIRST + PRESET_SLOT_COUNT <= 11);   // 11..15 stay empty
}

void test_defaults() {
    const LightSettings d = settings_defaults();
    TEST_ASSERT_EQUAL_UINT8(100, d.brightness);
    for (int i = 0; i < NUM_STRIPS; i++) {
        TEST_ASSERT_EQUAL_UINT8(1, d.on[i]);
        TEST_ASSERT_EQUAL_UINT8(DEFAULT_SLOT, d.active[i]);
        TEST_ASSERT_EQUAL_UINT16(0, d.whiteK[i]);
    }
}

void test_exact_bytes_are_pinned() {
    uint8_t b[SETTINGS_BLOB_BYTES];
    TEST_ASSERT_EQUAL(18, settings_blob_encode(sample(), b));
    const uint8_t want[18] = {
        2,                  // version
        70,                 // brightness
        1, 0, 1, 0,         // on, per strip
        0, 4, 10, 15,       // active slot, per strip
        0, 0,  0xD0, 0x07,  0x64, 0x19,  0xE4, 0x0C   // white 0, 2000, 6500, 3300 (little-endian)
    };
    TEST_ASSERT_EQUAL_UINT8_ARRAY(want, b, 18);
}

void test_round_trip() {
    uint8_t b[SETTINGS_BLOB_BYTES];
    const LightSettings in = sample();
    settings_blob_encode(in, b);
    LightSettings out = settings_defaults();
    TEST_ASSERT_TRUE(settings_blob_decode(b, sizeof(b), &out));
    TEST_ASSERT_EQUAL_UINT8(in.brightness, out.brightness);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(in.on, out.on, NUM_STRIPS);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(in.active, out.active, NUM_STRIPS);
    TEST_ASSERT_EQUAL_UINT16_ARRAY(in.whiteK, out.whiteK, NUM_STRIPS);
}

void test_wrong_version_or_length_is_refused_and_leaves_output_alone() {
    uint8_t b[SETTINGS_BLOB_BYTES];
    settings_blob_encode(sample(), b);
    LightSettings out = settings_defaults();
    out.brightness = 33;

    uint8_t bad[SETTINGS_BLOB_BYTES];
    memcpy(bad, b, sizeof(b));
    bad[0] = 1;
    TEST_ASSERT_FALSE(settings_blob_decode(bad, sizeof(bad), &out));
    bad[0] = 3;
    TEST_ASSERT_FALSE(settings_blob_decode(bad, sizeof(bad), &out));
    TEST_ASSERT_FALSE(settings_blob_decode(b, sizeof(b) - 1, &out));
    TEST_ASSERT_FALSE(settings_blob_decode(b, sizeof(b) + 1, &out));
    TEST_ASSERT_FALSE(settings_blob_decode(b, 0, &out));
    TEST_ASSERT_FALSE(settings_blob_decode(nullptr, sizeof(b), &out));
    TEST_ASSERT_EQUAL_UINT8(33, out.brightness);                   // never written
}

void test_each_bad_field_falls_back_without_losing_the_others() {
    uint8_t b[SETTINGS_BLOB_BYTES];
    settings_blob_encode(sample(), b);
    b[1] = 250;                           // brightness over 100
    b[2] = 7;                             // strip 0 "on" that is neither 0 nor 1: counts as on
    b[6 + 1] = 16;                        // strip 1 active slot out of range
    b[10 + 2] = 0x0F; b[10 + 3] = 0x27;   // strip 1 white = 9999 K, out of range
    b[10 + 4] = 0xCF; b[10 + 5] = 0x07;   // strip 2 white = 1999 K, one below the range
    LightSettings out;
    TEST_ASSERT_TRUE(settings_blob_decode(b, sizeof(b), &out));
    TEST_ASSERT_EQUAL_UINT8(100, out.brightness);
    TEST_ASSERT_EQUAL_UINT8(1, out.on[0]);
    TEST_ASSERT_EQUAL_UINT8(DEFAULT_SLOT, out.active[1]);
    TEST_ASSERT_EQUAL_UINT8(10, out.active[2]);          // untouched
    TEST_ASSERT_EQUAL_UINT16(0, out.whiteK[1]);
    TEST_ASSERT_EQUAL_UINT16(0, out.whiteK[2]);
    TEST_ASSERT_EQUAL_UINT16(3300, out.whiteK[3]);       // untouched
}

void test_white_range_edges_survive() {
    LightSettings s = settings_defaults();
    s.whiteK[0] = WHITE_MIN_K; s.whiteK[1] = WHITE_MAX_K;
    uint8_t b[SETTINGS_BLOB_BYTES];
    settings_blob_encode(s, b);
    LightSettings out;
    TEST_ASSERT_TRUE(settings_blob_decode(b, sizeof(b), &out));
    TEST_ASSERT_EQUAL_UINT16(WHITE_MIN_K, out.whiteK[0]);
    TEST_ASSERT_EQUAL_UINT16(WHITE_MAX_K, out.whiteK[1]);
}

void test_encode_cleans_bad_input() {
    LightSettings s = settings_defaults();
    s.brightness = 200; s.active[2] = 99; s.whiteK[3] = 12345; s.on[1] = 9;
    uint8_t b[SETTINGS_BLOB_BYTES];
    settings_blob_encode(s, b);
    LightSettings out;
    TEST_ASSERT_TRUE(settings_blob_decode(b, sizeof(b), &out));
    TEST_ASSERT_EQUAL_UINT8(100, out.brightness);
    TEST_ASSERT_EQUAL_UINT8(DEFAULT_SLOT, out.active[2]);
    TEST_ASSERT_EQUAL_UINT16(0, out.whiteK[3]);
    TEST_ASSERT_EQUAL_UINT8(1, out.on[1]);
}

void test_old_single_value_settings_carry_over_to_every_strip() {
    // What the first firmware saved: {version 1, active slot 7, brightness 55, on 0, white 4000 K (0x0FA0)}.
    const uint8_t old[6] = {1, 7, 55, 0, 0xA0, 0x0F};
    LightSettings out;
    TEST_ASSERT_TRUE(settings_blob_decode_v1(old, sizeof(old), &out));
    TEST_ASSERT_EQUAL_UINT8(55, out.brightness);
    for (int i = 0; i < NUM_STRIPS; i++) {
        TEST_ASSERT_EQUAL_UINT8(0, out.on[i]);
        TEST_ASSERT_EQUAL_UINT16(4000, out.whiteK[i]);
        TEST_ASSERT_EQUAL_UINT8(DEFAULT_SLOT, out.active[i]);   // the old slot number meant something else
    }
}

void test_old_settings_checks() {
    LightSettings out = settings_defaults();
    out.brightness = 33;
    const uint8_t v2[6] = {2, 0, 0, 0, 0, 0};
    const uint8_t ok[6] = {1, 0, 80, 1, 0, 0};
    TEST_ASSERT_FALSE(settings_blob_decode_v1(v2, 6, &out));
    TEST_ASSERT_FALSE(settings_blob_decode_v1(ok, 5, &out));
    TEST_ASSERT_FALSE(settings_blob_decode_v1(ok, 7, &out));
    TEST_ASSERT_FALSE(settings_blob_decode_v1(nullptr, 6, &out));
    TEST_ASSERT_EQUAL_UINT8(33, out.brightness);
    const uint8_t wild[6] = {1, 200, 250, 5, 0x0F, 0x27};   // brightness 250, white 9999 K
    TEST_ASSERT_TRUE(settings_blob_decode_v1(wild, 6, &out));
    TEST_ASSERT_EQUAL_UINT8(100, out.brightness);
    TEST_ASSERT_EQUAL_UINT8(1, out.on[0]);
    TEST_ASSERT_EQUAL_UINT16(0, out.whiteK[0]);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_slot_layout);
    RUN_TEST(test_defaults);
    RUN_TEST(test_exact_bytes_are_pinned);
    RUN_TEST(test_round_trip);
    RUN_TEST(test_wrong_version_or_length_is_refused_and_leaves_output_alone);
    RUN_TEST(test_each_bad_field_falls_back_without_losing_the_others);
    RUN_TEST(test_white_range_edges_survive);
    RUN_TEST(test_encode_cleans_bad_input);
    RUN_TEST(test_old_single_value_settings_carry_over_to_every_strip);
    RUN_TEST(test_old_settings_checks);
    return UNITY_END();
}
