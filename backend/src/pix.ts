const tlv = (id: string, value: string) => {
    const size = Buffer.byteLength(value, 'utf8');
    if (size > 99) throw new Error('Pix field too long');
    return id + String(size).padStart(2, '0') + value;
};

const crc16 = (value: string) => {
    let crc = 0xffff;
    for (const byte of Buffer.from(value, 'utf8')) {
        crc ^= byte << 8;
        for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
        crc &= 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
};

const merchantText = (value: string, max: number) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function isPixKey(value:string) {
    const key=value.trim();
    return /^\+?\d{10,15}$/.test(key)||/^\d{11}$/.test(key)||/^\d{14}$/.test(key)||/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(key)||/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key);
}

export function pendingPixAmount(order: {totalCents:number;paymentStatus:string;status:string;counterPayment?:{amountCents:number}|null;events?:{details:unknown}[]}) {
    if (order.paymentStatus !== 'PENDING' || order.status === 'CANCELLED') return 0;
    const eventPaid = (order.events || []).reduce((sum, event) => {
        const details = event.details && typeof event.details === 'object' && !Array.isArray(event.details) ? event.details as Record<string, unknown> : {};
        const amount = Number(details.amountCents);
        return sum + (Number.isSafeInteger(amount) && amount > 0 ? amount : 0);
    }, 0);
    const paid = Math.max(order.counterPayment?.amountCents || 0, eventPaid);
    return Math.max(0, order.totalCents - paid);
}

export function buildPixPayload(input: { key: string; amountCents: number; merchantName: string; city: string; txid?: string }) {
    const key = input.key.trim();
    if (!isPixKey(key) || Buffer.byteLength(key, 'utf8') > 77 || /[\u0000-\u001f]/.test(key)) throw new Error('Invalid Pix key');
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > 100_000_000) throw new Error('Invalid Pix amount');
    const name = merchantText(input.merchantName, 25), city = merchantText(input.city, 15);
    if (!name || !city) throw new Error('Invalid Pix merchant');
    const txid = (input.txid || '***').replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 25) || '***';
    const merchantAccount = tlv('00', 'BR.GOV.BCB.PIX') + tlv('01', key);
    const additional = tlv('05', txid);
    const body = tlv('00', '01') + tlv('01', '11') + tlv('26', merchantAccount) + tlv('52', '0000') + tlv('53', '986') + tlv('54', (input.amountCents / 100).toFixed(2)) + tlv('58', 'BR') + tlv('59', name) + tlv('60', city) + tlv('62', additional) + '6304';
    return body + crc16(body);
}
