import { writeAudit } from './audit';
import type { ClinicStore } from './types';

export function completeStaffTraining(store: ClinicStore, staffId: string): boolean {
  const staff = store.staff.find((item) => item.id === staffId);
  if (!staff) return false;
  staff.trained = true;
  writeAudit(store, 'E', '0', 'staff-training', {
    staffId,
    role: staff.role,
    simulation: 'review-unverified-summary-and-reverify-id',
  });
  return true;
}

export function trainAllGoLiveStaff(store: ClinicStore): boolean {
  for (const staff of store.staff) {
    completeStaffTraining(store, staff.id);
  }
  return store.staff.every((staff) => staff.trained);
}

export function trainingGatePasses(store: ClinicStore): boolean {
  return store.staff.length > 0 && store.staff.every((staff) => staff.trained);
}
