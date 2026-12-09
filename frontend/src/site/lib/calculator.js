// Lead-loss estimate. Basis: Lead Response Management Study (MIT / InsideSales.com): leads contacted
// within 5 minutes were 21x more likely to qualify than after 30 minutes. We use far smaller,
// conservative lifts so the estimate stays credible, and cap the improved close rate at 50%.
export const RESPONSE_TIMES = [
    { id: "5m", label: "Under 5 minutes", lift: 1 },
    { id: "30m", label: "5 to 30 minutes", lift: 1.5 },
    { id: "2h", label: "30 minutes to 2 hours", lift: 2 },
    { id: "24h", label: "2 to 24 hours", lift: 2.5 },
    { id: "1d", label: "More than a day", lift: 3 },
];
const MAX_CLOSE = 0.5;
export function leadLoss(i) {
    const leads = Math.max(0, i.leads || 0), value = Math.max(0, i.dealValue || 0);
    const rate = Math.min(Math.max(0, i.closeRatePct || 0), 100) / 100;
    const lift = RESPONSE_TIMES.find((r) => r.id === i.response)?.lift ?? 1;
    const fastRate = Math.max(rate, Math.min(rate * lift, MAX_CLOSE));
    const lostDeals = leads * (fastRate - rate);
    const monthly = lostDeals * value;
    return { lostDeals, monthly, yearly: monthly * 12, currentRatePct: rate * 100, fastRatePct: fastRate * 100 };
}
