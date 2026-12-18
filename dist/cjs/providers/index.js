"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaystackProvider = exports.MonnifyProvider = exports.FlutterwaveProvider = void 0;
exports.createProvider = createProvider;
const errors_js_1 = require("../errors.js");
const adapter_js_1 = require("./flutterwave/adapter.js");
const adapter_js_2 = require("./monnify/adapter.js");
const adapter_js_3 = require("./paystack/adapter.js");
const AVAILABLE = ['paystack', 'monnify', 'flutterwave'];
function createProvider(config) {
    if (typeof config !== 'object' || config === null) {
        throw (0, errors_js_1.invalidInput)('VinPay.create needs a config object');
    }
    switch (config.provider) {
        case 'paystack':
            return new adapter_js_3.PaystackProvider(config);
        case 'monnify':
            return new adapter_js_2.MonnifyProvider(config);
        case 'flutterwave':
            return new adapter_js_1.FlutterwaveProvider(config);
        default:
            throw (0, errors_js_1.invalidInput)(`Unknown provider "${String(config.provider)}". ` +
                `This version supports: ${AVAILABLE.join(', ')}.`);
    }
}
var adapter_js_4 = require("./flutterwave/adapter.js");
Object.defineProperty(exports, "FlutterwaveProvider", { enumerable: true, get: function () { return adapter_js_4.FlutterwaveProvider; } });
var adapter_js_5 = require("./monnify/adapter.js");
Object.defineProperty(exports, "MonnifyProvider", { enumerable: true, get: function () { return adapter_js_5.MonnifyProvider; } });
var adapter_js_6 = require("./paystack/adapter.js");
Object.defineProperty(exports, "PaystackProvider", { enumerable: true, get: function () { return adapter_js_6.PaystackProvider; } });
//# sourceMappingURL=index.js.map