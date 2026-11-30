// Single source of truth for risk levels, so score, label and explanation stay consistent.
export const levels = {
  critical: { rank: 4, badge: 'Nên dừng lại', short: 'Rất cao' },
  high: { rank: 3, badge: 'Rủi ro cao', short: 'Cao' },
  medium: { rank: 2, badge: 'Nên kiểm tra thêm', short: 'Cần chú ý' },
  low: { rank: 1, badge: 'Chưa thấy dấu hiệu rõ', short: 'Thấp' },
  unknown: { rank: 0, badge: 'Chưa đủ cơ sở đánh giá', short: 'Chưa rõ' },
};

export const osintStatuses = {
  exact: 'Khớp chính xác',
  partial: 'Chỉ khớp một phần',
  unverified: 'Chưa xác minh',
  none: 'Không thấy kết quả (không có nghĩa là an toàn)',
  not_run: 'Chưa tra cứu',
};

export function levelFromScore(score) {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}
