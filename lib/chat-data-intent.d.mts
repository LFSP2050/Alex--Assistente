export type ConnectedDataIntent = { calendar: boolean; todoist: boolean; metricool: boolean };
export function detectConnectedDataIntent(message: string): ConnectedDataIntent;
