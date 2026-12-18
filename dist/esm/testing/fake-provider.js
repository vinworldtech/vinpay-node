import { hmacHex, safeEqual } from '../crypto.js';
import { VinPayError } from '../errors.js';
import { getHeader } from '../headers.js';
export const FAKE_SIGNATURE_HEADER = 'x-vinpay-fake-signature';
const DEFAULT_WEBHOOK_SECRET = 'vinpay-fake-webhook-secret';
const DEFAULT_BANKS = [
    { code: '044', name: 'Access Bank' },
    { code: '058', name: 'Guaranty Trust Bank' },
    { code: '057', name: 'Zenith Bank' },
];
/**
 * An in-memory provider for tests and local development. It never makes a network call and
 * is shipped from a separate entry point so it can never be mistaken for a real provider.
 */
export class FakeProvider {
    name = 'fake';
    environment;
    webhookSecret;
    banks;
    accounts;
    transactions = new Map();
    sequence = 0;
    constructor(options = {}) {
        this.environment = options.environment ?? 'test';
        this.webhookSecret = options.webhookSecret ?? DEFAULT_WEBHOOK_SECRET;
        this.banks = options.banks ?? DEFAULT_BANKS;
        this.accounts = options.accounts ?? {};
    }
    async createCheckout(input) {
        if (this.transactions.has(input.reference)) {
            throw new VinPayError('duplicate_reference', `Reference "${input.reference}" was already used`, {
                provider: this.name,
            });
        }
        this.sequence += 1;
        const providerReference = `fake_${this.sequence}`;
        this.transactions.set(input.reference, {
            reference: input.reference,
            providerReference,
            provider: this.name,
            status: 'pending',
            amount: input.amount,
            fees: null,
            channel: null,
            paidAt: null,
            customer: { email: input.customer.email, name: input.customer.name ?? null },
            metadata: input.metadata ?? {},
            failureReason: null,
            raw: { input },
        });
        return {
            paymentUrl: `https://checkout.fake.vinpay.invalid/${encodeURIComponent(input.reference)}`,
            reference: input.reference,
            providerReference,
        };
    }
    async verifyTransaction(reference) {
        return this.find(reference);
    }
    /** Settles a pending payment, as the payer finishing checkout would. `paidAmount` simulates a short payment. */
    complete(reference, outcome = 'succeeded', paidAmount) {
        const current = this.find(reference);
        const succeeded = outcome === 'succeeded';
        const updated = {
            ...current,
            status: outcome,
            amount: paidAmount ?? current.amount,
            channel: succeeded ? 'card' : null,
            paidAt: succeeded ? new Date() : null,
            failureReason: succeeded ? null : outcome,
        };
        this.transactions.set(reference, updated);
        return updated;
    }
    /** A webhook body and headers signed the way `parseWebhook` expects. */
    webhookFor(reference) {
        const transaction = this.find(reference);
        const type = transaction.status === 'succeeded' ? 'payment.succeeded' : 'payment.failed';
        const body = JSON.stringify({
            id: `evt_${transaction.providerReference ?? reference}`,
            type,
            reference,
            occurredAt: new Date().toISOString(),
        });
        return { body, headers: { [FAKE_SIGNATURE_HEADER]: hmacHex('sha512', this.webhookSecret, body) } };
    }
    async parseWebhook(rawBody, headers) {
        const signature = getHeader(headers, FAKE_SIGNATURE_HEADER);
        const expected = hmacHex('sha512', this.webhookSecret, rawBody);
        if (signature === undefined || !safeEqual(signature, expected)) {
            throw new VinPayError('invalid_signature', 'Webhook signature does not match', {
                provider: this.name,
            });
        }
        const text = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
        const body = JSON.parse(text);
        return {
            id: String(body.id),
            type: isKnownType(body.type) ? body.type : 'unknown',
            reference: typeof body.reference === 'string' ? body.reference : null,
            provider: this.name,
            occurredAt: typeof body.occurredAt === 'string' ? new Date(body.occurredAt) : null,
            raw: body,
        };
    }
    async listBanks() {
        return this.banks;
    }
    async resolveAccount(accountNumber, bankCode) {
        const accountName = this.accounts[`${bankCode}:${accountNumber}`];
        if (accountName === undefined) {
            throw new VinPayError('not_found', 'Account not found', { provider: this.name });
        }
        return { accountNumber, accountName, bankCode };
    }
    find(reference) {
        const transaction = this.transactions.get(reference);
        if (transaction === undefined) {
            throw new VinPayError('not_found', `No transaction with reference "${reference}"`, {
                provider: this.name,
            });
        }
        return transaction;
    }
}
function isKnownType(value) {
    return value === 'payment.succeeded' || value === 'payment.failed';
}
//# sourceMappingURL=fake-provider.js.map