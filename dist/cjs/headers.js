"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getHeader = getHeader;
/** Case-insensitive header lookup over a Fetch `Headers` object or a Node/Express header record. */
function getHeader(headers, name) {
    if (isFetchHeaders(headers)) {
        return headers.get(name) ?? undefined;
    }
    const wanted = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() !== wanted)
            continue;
        return typeof value === 'string' ? value : value?.[0];
    }
    return undefined;
}
function isFetchHeaders(headers) {
    return typeof headers.get === 'function';
}
//# sourceMappingURL=headers.js.map