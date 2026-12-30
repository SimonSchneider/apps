// The plan that was open last on this device.
const PLAN = "parplan.plan";

export const savedPlan = (): string | null => localStorage.getItem(PLAN);

export const forgetPlan = (): void => localStorage.removeItem(PLAN);

export const savePlan = (id: string): void => localStorage.setItem(PLAN, id);
