// Builds synthetic VietQR (EMVCo merchant-presented) payloads for tests. Dummy accounts only.
import { crc16 } from '../../src/lib/qr.js';

export const field = (tag, value) => `${tag}${String(value.length).padStart(2, '0')}${value}`;

// Pass `null` for a field to leave its tag out. `extra` is appended raw before the CRC (e.g. a duplicate tag).
export function vietqr({
  initiation = '11', guid = 'A000000727', bin = '970436', account = '0011009999', service = 'QRIBFTTA',
  currency = '704', amount = null, country = 'VN', name = 'NGUYEN VAN A', city = 'HA NOI', memo = null, bill = null,
  additional = null, extra = '',
} = {}) {
  const merchant = field('00', guid) + field('01', field('00', bin) + field('01', account)) + (service ? field('02', service) : '');
  const data = additional ?? [bill ? field('01', bill) : '', memo ? field('08', memo) : ''].join('');
  const body = [
    field('00', '01'),
    initiation != null ? field('01', initiation) : '',
    field('38', merchant),
    currency != null ? field('53', currency) : '',
    amount != null ? field('54', amount) : '',
    country != null ? field('58', country) : '',
    name != null ? field('59', name) : '',
    city != null ? field('60', city) : '',
    data ? field('62', data) : '',
    extra,
  ].join('');
  return `${body}6304${crc16(`${body}6304`)}`;
}

// Replaces the CRC with a wrong (but well-formed) value.
export const withBadCrc = (payload) => `${payload.slice(0, -4)}${payload.slice(-4) === '0000' ? '0001' : '0000'}`;

// Changes text inside the payload but keeps the old CRC, like an edited code.
export const tamper = (payload, from, to) => payload.replace(from, to);

export const check = (report, id) => report.checks.find((c) => c.id === id);
