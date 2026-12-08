// json_body.h -- shared by the POST routes that read a JSON body (/api/pattern, /api/tuning, /api/strips, /api/wifi).
//
// Register such a route like this: the handler gets the parsed JSON, and never sees chunks, buffers or parse errors.
//
//     server.on("/api/x", HTTP_POST, reject_empty_body, nullptr,
//               json_body_handler([](AsyncWebServerRequest *req, JsonDocument &doc) { ... req->send(...); }));
//
// Those routes do their work, and answer, inside the body callback, which the web server only calls when the request
// actually has a body. So the "request complete" handler would normally be empty. With an empty body the callback never
// runs, nothing answers, and the board closes the connection after about 3.5 s. Use this as the handler instead:
// it answers 400 at once when there is no body, and does nothing otherwise (the body callback has already answered).

#pragma once
#include <ESPAsyncWebServer.h>
#include <ArduinoJson.h>
#include <functional>
#include <memory>
#include "net/param_parse.h"
#include "led/strip_mask.h"

// ---- Form / query parameters (the small POST routes: /api/select, /api/white, /api/power, /api/brightness) ----

// The parameter's value from the form body, else from the query string; false if it is in neither.
static inline bool get_param(AsyncWebServerRequest *r, const char *name, String &out) {
    const AsyncWebParameter *p = r->hasParam(name, true) ? r->getParam(name, true)
                               : (r->hasParam(name, false) ? r->getParam(name, false) : nullptr);
    if (!p) return false;
    out = p->value();
    return true;
}

static inline void send_error(AsyncWebServerRequest *r, const String &message) {
    r->send(400, "application/json", String("{\"error\":\"") + message + "\"}");
}

// get_param + strict whole-number parse (see param_parse.h) + range check, answering 400 itself on any failure.
// Errors read "missing <name> parameter" or "<name> must be a whole number <lo>-<hi>".
// Returns true only if *out is valid and the caller should carry on.
static inline bool require_int_param(AsyncWebServerRequest *r, const char *name, int lo, int hi, int *out) {
    String v;
    if (!get_param(r, name, v)) { send_error(r, String("missing ") + name + " parameter"); return false; }
    if (!parse_whole_number(v.c_str(), lo, hi, out)) {
        send_error(r, String(name) + " must be a whole number " + lo + "-" + hi);
        return false;
    }
    return true;
}

// The optional `strip` parameter (0..3) of /api/select, /api/white and /api/power, as a strip mask (see strip_mask.h):
// absent means every strip. Answers 400 itself, and returns false, if it is present but not a strip number.
static inline bool require_strip_mask(AsyncWebServerRequest *r, uint8_t *mask) {
    String v;
    const bool given = get_param(r, "strip", v);
    if (parse_strip_mask(given ? v.c_str() : nullptr, mask)) return true;
    send_error(r, String("strip must be 0-") + (NUM_STRIPS - 1) + " (or left out for all strips)");
    return false;
}

static inline void reject_empty_body(AsyncWebServerRequest *r) {
    if (r->contentLength() == 0) r->send(400, "application/json", "{\"error\":\"empty body\"}");
}

// The body of a request arrives in chunks. This collects them, and once the last one is in, parses the JSON and calls
// `fn` with it; a body that is not valid JSON is answered with 400 "malformed JSON" without calling `fn`. `fn` answers
// the request itself. Each route gets its own buffer (one per call of this function), kept for the life of the server.
typedef std::function<void(AsyncWebServerRequest *, JsonDocument &)> JsonBodyFn;

static inline ArBodyHandlerFunction json_body_handler(JsonBodyFn fn) {
    auto buf = std::make_shared<String>();
    return [buf, fn](AsyncWebServerRequest *req, uint8_t *data, size_t len, size_t index, size_t total) {
        if (index == 0) *buf = "";
        buf->concat((const char *)data, len);
        if (index + len != total) return;

        JsonDocument doc;
        if (deserializeJson(doc, *buf)) {
            send_error(req, "malformed JSON");
            return;
        }
        fn(req, doc);
    };
}
