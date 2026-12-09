'use strict';
const AR = '٠١٢٣٤٥٦٧٨٩';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const STATUS = {
  new: { label: 'جديد', color: '#C9D8E8', ink: '#3A4C5E' },
  doing: { label: 'قيد التنفيذ', color: '#F6CFA6', ink: '#8A5A22' },
  review: { label: 'بانتظار المراجعة', color: '#E7D7B8', ink: '#7A6432' },
  done: { label: 'مكتمل', color: '#CBDFC1', ink: '#3F7029' },
};
const NEXT = { new: 'doing', doing: 'review', review: 'done', done: null };
const MEMBER_STATUS = { available: 'متاح', busy: 'مشغول', away: 'خارج المكتب' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function ar(n) { return String(n).replace(/\d/g, d => AR[+d]); }
function dayLabel(iso, today) {
  if (!iso) return 'بدون تاريخ';
  const d = iso.slice(0, 10);
  if (d === today) return 'اليوم';
  const t = new Date(today + 'T00:00:00Z').getTime();
  const x = new Date(d + 'T00:00:00Z').getTime();
  const diff = Math.round((x - t) / 86400000);
  if (diff === 1) return 'غداً';
  if (diff === -1) return 'أمس';
  const dt = new Date(d + 'T00:00:00Z');
  const s = ar(dt.getUTCDate()) + ' ' + MONTHS[dt.getUTCMonth()];
  return diff < 0 ? s + ' · متأخرة' : s;
}
function chip(status) {
  const s = STATUS[status] || STATUS.new;
  return `<span class="chip" style="background:${s.color};color:${s.ink}">${s.label}</span>`;
}
function initials(name) { return (name || '؟').trim().charAt(0); }
module.exports = { esc, ar, dayLabel, chip, STATUS, NEXT, MEMBER_STATUS, initials, MONTHS };
