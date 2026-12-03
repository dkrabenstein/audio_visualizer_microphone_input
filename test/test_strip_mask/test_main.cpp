// Choosing which strips an API call applies to (src/led/strip_mask.h).
#include <unity.h>
#include "led/strip_mask.h"

void setUp() {}
void tearDown() {}

static bool parses(const char *s, uint8_t expect) {
    uint8_t m = 0xEE;
    return parse_strip_mask(s, &m) && m == expect;
}
static bool refused(const char *s) {
    uint8_t m = 0xEE;
    return !parse_strip_mask(s, &m) && m == 0xEE;   // *out must stay untouched
}

void test_no_parameter_means_every_strip() {
    TEST_ASSERT_TRUE(parses(nullptr, ALL_STRIPS_MASK));
    TEST_ASSERT_EQUAL_UINT8(0x0F, ALL_STRIPS_MASK);   // four strips
}

void test_each_strip_number_selects_only_that_strip() {
    TEST_ASSERT_TRUE(parses("0", 0x01));
    TEST_ASSERT_TRUE(parses("1", 0x02));
    TEST_ASSERT_TRUE(parses("2", 0x04));
    TEST_ASSERT_TRUE(parses("3", 0x08));
}

void test_anything_else_is_refused() {
    TEST_ASSERT_TRUE(refused("4"));       // one past the last strip
    TEST_ASSERT_TRUE(refused("9"));
    TEST_ASSERT_TRUE(refused("-1"));
    TEST_ASSERT_TRUE(refused(""));        // present but empty: a typo, not "all"
    TEST_ASSERT_TRUE(refused("01"));
    TEST_ASSERT_TRUE(refused("00"));
    TEST_ASSERT_TRUE(refused(" 1"));
    TEST_ASSERT_TRUE(refused("+1"));
    TEST_ASSERT_TRUE(refused("1 "));
    TEST_ASSERT_TRUE(refused("all"));
    TEST_ASSERT_TRUE(refused("a"));
    TEST_ASSERT_TRUE(refused("1.0"));
}

void test_strip_in_mask() {
    TEST_ASSERT_TRUE(strip_in_mask(0x05, 0));
    TEST_ASSERT_FALSE(strip_in_mask(0x05, 1));
    TEST_ASSERT_TRUE(strip_in_mask(0x05, 2));
    TEST_ASSERT_FALSE(strip_in_mask(0x05, 3));
    for (int s = 0; s < NUM_STRIPS; s++) TEST_ASSERT_TRUE(strip_in_mask(ALL_STRIPS_MASK, s));
    for (int s = 0; s < NUM_STRIPS; s++) TEST_ASSERT_FALSE(strip_in_mask(0, s));
    TEST_ASSERT_FALSE(strip_in_mask(0xFF, -1));          // not a strip, however many bits are set
    TEST_ASSERT_FALSE(strip_in_mask(0xFF, NUM_STRIPS));
}

void test_strips_agree() {
    uint8_t same[NUM_STRIPS] = {4, 4, 4, 4}, out = 99;
    TEST_ASSERT_TRUE(strips_agree(same, &out));
    TEST_ASSERT_EQUAL_UINT8(4, out);

    for (int odd = 0; odd < NUM_STRIPS; odd++) {   // any single strip being different makes them "mixed"
        uint8_t v[NUM_STRIPS] = {4, 4, 4, 4};
        v[odd] = 5;
        out = 99;
        TEST_ASSERT_FALSE(strips_agree(v, &out));
        TEST_ASSERT_EQUAL_UINT8(99, out);          // untouched
    }

    volatile uint16_t white[NUM_STRIPS] = {0, 0, 0, 0};   // the globals are volatile, as the routes read them
    uint16_t k = 1;
    TEST_ASSERT_TRUE(strips_agree(white, &k));
    TEST_ASSERT_EQUAL_UINT16(0, k);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_no_parameter_means_every_strip);
    RUN_TEST(test_each_strip_number_selects_only_that_strip);
    RUN_TEST(test_anything_else_is_refused);
    RUN_TEST(test_strip_in_mask);
    RUN_TEST(test_strips_agree);
    return UNITY_END();
}
