import { formatDateLocal } from '../../../shared/utils/invoiceAnalyticsDate';

export class ReportTrendBuilder {
  build(rows: any[], range: string, window: { from: Date; to: Date }) {
    const labels: string[] = [];
    const data: number[] = [];

    if (range === 'daily') {
      const map = new Map(rows.map((r) => [r.date, r.total || 0]));
      for (let d = new Date(window.from); d <= window.to; d.setDate(d.getDate() + 1)) {
        labels.push(this.format(d));
        data.push(map.get(this.formatDateKey(d)) || 0);
      }
    } else if (range === 'weekly') {
      const map = new Map(rows.map((r) => [r.weekStart, r.total || 0]));

      let d = new Date(window.from);
      d.setDate(d.getDate() - d.getDay());

      while (d <= window.to) {
        labels.push(this.format(d));
        data.push(map.get(this.formatDateKey(d)) || 0);
        d.setDate(d.getDate() + 7);
      }
    } else if (range === 'monthly') {
      const map = new Map(rows.map((r) => [`${r.year}-${r.month}`, r.total || 0]));
      let d = new Date(window.from.getFullYear(), window.from.getMonth(), 1);
      while (d <= window.to) {
        labels.push(d.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }));
        data.push(map.get(`${d.getFullYear()}-${d.getMonth() + 1}`) || 0);
        d.setMonth(d.getMonth() + 1);
      }
    } else {
      const map = new Map(rows.map((r) => [r.year, r.total || 0]));

      for (let y = window.from.getFullYear(); y <= window.to.getFullYear(); y++) {
        labels.push(String(y));
        data.push(map.get(y) || 0);
      }
    }
    return {
      labels,
      datasets: [{ data }],
    };
  }
  private format(d: Date) {
    return d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' });
  }
  private formatDateKey(d: Date) {
    return formatDateLocal(d);
  }
}
