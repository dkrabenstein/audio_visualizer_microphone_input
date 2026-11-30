// slot_store.h -- the 16 pattern slots: held in RAM while running, saved to flash (NVS) when they change.
//
// Each strip shows one slot at a time, chosen separately (ram_store_activate takes a mask of strips).
//
// Slot layout:
//    0..3    one per strip (slot N is strip N's own: the Custom and Basic tabs write here, so changing one strip's
//            program never touches another strip's). Any strip may still select any filled slot.
//    4..10   the seven built-in patterns. Slot 4 (audio_reactive) is built into the firmware; the page uploads the rest.
//    11..15  not used yet.
//
// Thread safety: the HTTP handlers (core 0) overwrite slots while the render task (core 1) reads the active ones.
// The render task therefore takes a copy with ram_store_snapshot(), under a lock, and never reads a slot directly.

#pragma once
#include <stdint.h>
#include "pattern/expr_vm.h"
#include "led/strip_config.h"

#define NUM_SLOTS 16

#define STRIP_SLOT_FIRST   0                   // slots 0..NUM_STRIPS-1: one per strip
#define PRESET_SLOT_FIRST  4                   // slots 4..10: the seven built-in patterns
#define PRESET_SLOT_COUNT  7
#define DEFAULT_SLOT       PRESET_SLOT_FIRST   // what every strip shows after a boot with nothing saved
static_assert(STRIP_SLOT_FIRST + NUM_STRIPS <= PRESET_SLOT_FIRST, "the per-strip slots must sit below the presets");
static_assert(PRESET_SLOT_FIRST + PRESET_SLOT_COUNT <= NUM_SLOTS, "the presets must fit in the slots");

struct RamSlot {
    bool used;
    char name[32];
    ExprProgram program;
};

// Call once at boot: puts the built-in audio-reactive pattern in slot 0, then restores whatever was saved in flash.
void slot_store_begin();

// Read-only view of one slot (slot < NUM_SLOTS). Used by /api/slots.
const RamSlot& slot_store_get(uint8_t slot);

void    ram_store_snapshot(ExprProgram out[NUM_STRIPS]);   // copies every strip's active program out, under one lock
uint8_t ram_store_activeSlot(uint8_t strip);               // the slot a strip is showing
// Points the strips in `stripMask` (see strip_mask.h) at `slot`, all at once. False, and nothing changes,
// if the slot is out of range or empty.
bool    ram_store_activate(uint8_t stripMask, uint8_t slot);
bool    ram_store_put(uint8_t slot, const char* name, const ExprProgram* p);    // RAM only
bool    ram_store_save(uint8_t slot, const char* name, const ExprProgram* p);   // RAM, and flash if it changed
