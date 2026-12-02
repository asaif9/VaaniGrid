import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FlaskConical,
  PackagePlus,
  ScanBarcode,
  ShieldCheck,
} from 'lucide-react';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import type { SampleBarcodeVerificationResult } from '../domain/multimodalIntelligenceEngine';
import type { SpecimenTask, StaffMember } from '../domain/types';
import {
  submitStockMovement,
  updateSpecimenStatusDirect,
  verifyLabSampleBarcodeApi,
} from '../services/api';

interface LabPharmacyViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
}

const NEXT_STATUS: Partial<
  Record<SpecimenTask['status'], 'COLLECTED' | 'IN_LAB_PROCESSING' | 'RESULT_READY'>
> = {
  QUEUED: 'COLLECTED',
  COLLECTED: 'IN_LAB_PROCESSING',
  IN_LAB_PROCESSING: 'RESULT_READY',
};

export const LabPharmacyView: React.FC<LabPharmacyViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
}) => {
  const [selectedItemId, setSelectedItemId] = useState(snapshot.inventory[0]?.id ?? '');
  useEffect(() => {
    if (!snapshot.inventory.some((i) => i.id === selectedItemId)) {
      setSelectedItemId(snapshot.inventory[0]?.id ?? '');
    }
  }, [snapshot.facility.id, snapshot.inventory, selectedItemId]);
  const [quantityDelta, setQuantityDelta] = useState('50');
  const [reason, setReason] = useState('Supplier GRN receipt verified');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Lab Visual Agent — Sample Tube Barcode Verifier state
  const [barcodeInput, setBarcodeInput] = useState(snapshot.specimenTasks[0]?.barcode ?? '');
  const [expectedPatientId, setExpectedPatientId] = useState('');
  const [barcodeResult, setBarcodeResult] = useState<SampleBarcodeVerificationResult | null>(null);
  const [barcodeBusy, setBarcodeBusy] = useState(false);

  useEffect(() => {
    setBarcodeInput(snapshot.specimenTasks[0]?.barcode ?? '');
    setExpectedPatientId('');
    setBarcodeResult(null);
  }, [snapshot.facility.id, snapshot.specimenTasks]);

  const { vgIdByPatientId, vgIdByServiceRequestId, vgIdByPatientName } = useMemo(() => {
    const byId = new Map(snapshot.patients.map((p) => [p.id, p.vaaniGridPatientId]));
    const bySr = new Map<string, string>();
    for (const sr of snapshot.serviceRequests) {
      const vg = byId.get(sr.patientRefId);
      if (vg) bySr.set(sr.id, vg);
    }
    const byName = new Map(snapshot.patients.map((p) => [p.fullName, p.vaaniGridPatientId]));
    return { vgIdByPatientId: byId, vgIdByServiceRequestId: bySr, vgIdByPatientName: byName };
  }, [snapshot.patients, snapshot.serviceRequests]);

  const runBarcodeVerification = async (overrideBarcode?: string, overrideExpectedPat?: string) => {
    const code = (overrideBarcode ?? barcodeInput).trim();
    if (!code) {
      setErrorMsg('Enter or scan a specimen tube barcode first.');
      return;
    }
    setBarcodeBusy(true);
    setErrorMsg(null);
    try {
      const res = await verifyLabSampleBarcodeApi({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        barcode: code,
        expectedPatientId: overrideExpectedPat ?? (expectedPatientId || undefined),
      });
      setBarcodeResult(res.verification);
      onStateUpdate(res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Barcode verification failed.');
    } finally {
      setBarcodeBusy(false);
    }
  };

  const handleAdvanceSpecimen = async (task: SpecimenTask) => {
    const nextStatus = NEXT_STATUS[task.status];
    if (!nextStatus) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await updateSpecimenStatusDirect(task.id, {
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        nextStatus,
      });
      onStateUpdate(res.state);
      setNoticeMsg(`Specimen ${task.barcode} moved to ${nextStatus}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update specimen status.');
    } finally {
      setBusy(false);
    }
  };

  const handleStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    const itemId = selectedItemId || snapshot.inventory[0]?.id;
    const delta = Number(quantityDelta);
    if (!itemId || !Number.isFinite(delta) || delta === 0) {
      setErrorMsg('Please select an inventory SKU and enter a non-zero quantity.');
      return;
    }
    setBusy(true);
    try {
      const res = await submitStockMovement({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        inventoryItemId: itemId,
        quantityDelta: delta,
        reason,
      });
      onStateUpdate(res.state);
      setNoticeMsg(
        res.approvalNotice ??
          `Stock movement (${delta > 0 ? '+' : ''}${delta}) recorded and audited.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Stock ledger update denied.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div role="status" className="p-3.5 rounded-lg border border-teal-200 bg-teal-50 text-sm text-teal-900">
          {noticeMsg}
        </div>
      )}

      {/* Lab Visual Agent — Sample Tube Barcode & Chain-of-Custody Verifier */}
      <section className="vg-panel p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ScanBarcode className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Lab Visual Agent · Sample Tube Barcode Verifier
              </h2>
              <p className="text-xs text-slate-500">
                Verifies sample barcodes against authorized ServiceRequests and canonical VG-PAT IDs. Hard-stops on patient identity mismatch; never evaluates specimen medical suitability from visual appearance.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {snapshot.specimenTasks[0] && (
              <button
                type="button"
                disabled={barcodeBusy}
                onClick={() => {
                  const sample = snapshot.specimenTasks[0];
                  setBarcodeInput(sample.barcode);
                  setExpectedPatientId('');
                  void runBarcodeVerification(sample.barcode, '');
                }}
                className="min-h-9 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100/70 text-teal-900 text-xs font-medium whitespace-nowrap shrink-0 hc:border-slate-900 hc:bg-white hc:text-black"
              >
                Verify {snapshot.specimenTasks[0].barcode}
              </button>
            )}
            {snapshot.specimenTasks[0] && snapshot.patients.length > 1 && (
              <button
                type="button"
                disabled={barcodeBusy}
                onClick={() => {
                  const sample = snapshot.specimenTasks[0];
                  const wrongPatient =
                    snapshot.patients.find(
                      (p) => p.fullName.toLowerCase() !== sample.patientName.toLowerCase()
                    ) ?? snapshot.patients[1];
                  setBarcodeInput(sample.barcode);
                  setExpectedPatientId(wrongPatient.id);
                  void runBarcodeVerification(sample.barcode, wrongPatient.id);
                }}
                className="min-h-9 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100/70 text-rose-900 text-xs font-medium whitespace-nowrap shrink-0 hc:border-rose-900 hc:bg-white"
              >
                Test Mismatch Hard-Stop
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label htmlFor="lab-barcode-input" className="block text-xs font-medium text-slate-700 mb-1">
              Scanned Sample Barcode
            </label>
            <input
              id="lab-barcode-input"
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="e.g. SMP-BLR-5201"
              className="w-full min-h-10 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="lab-expected-patient" className="block text-xs font-medium text-slate-700 mb-1">
              Expected Desk Patient (Optional Cross-Check)
            </label>
            <select
              id="lab-expected-patient"
              value={expectedPatientId}
              onChange={(e) => setExpectedPatientId(e.target.value)}
              className="w-full min-h-10 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Any authorized patient in clinic</option>
              {snapshot.patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.vaaniGridPatientId})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="button"
              disabled={barcodeBusy}
              onClick={() => void runBarcodeVerification()}
              className="w-full min-h-10 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              {barcodeBusy ? 'Verifying…' : 'Verify Barcode'}
            </button>
          </div>
        </div>

        {barcodeResult && (
          <div
            role="status"
            className={`rounded-lg border p-3 text-xs space-y-1 ${
              barcodeResult.outcome === 'MATCHED_AUTHORIZED'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950 hc:border-slate-900 hc:bg-white'
                : 'border-rose-300 bg-rose-50 text-rose-950 hc:border-rose-900 hc:bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              {barcodeResult.outcome === 'MATCHED_AUTHORIZED' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span>
                {barcodeResult.outcome.replace(/_/g, ' ')} · {barcodeResult.barcode}
              </span>
              <span className="font-mono text-[11px] opacity-80">
                · {barcodeResult.chainOfCustodyStep.replace(/_/g, ' ')}
              </span>
            </div>
            <p>{barcodeResult.spokenGuidance}</p>
            <p className="text-[11px] opacity-80">{barcodeResult.safetyNotice}</p>
          </div>
        )}
      </section>

      {/* Lab Orders & Specimen Tracking */}
      <section className="vg-panel p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Laboratory Orders & Specimen Collection
              </h2>
              <p className="text-xs text-slate-500">
                FHIR ServiceRequests require Doctor authorization before specimen tasks are queued
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* ServiceRequests */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">Clinical ServiceRequests</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 font-medium">FHIR Ref</th>
                    <th className="py-2 px-3 font-medium">Patient & Tests</th>
                    <th className="py-2 px-3 font-medium">Authorization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.serviceRequests.map((sr) => {
                    const vgId = vgIdByPatientId.get(sr.patientRefId);
                    return (
                      <tr key={sr.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono text-slate-600">{sr.fhirResourceId}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">
                            {sr.patientName}
                            {vgId ? (
                              <span className="ml-1.5 font-mono text-[11px] text-teal-800">{vgId}</span>
                            ) : null}
                          </div>
                          <div className="text-slate-500">{sr.testNames.join(', ')}</div>
                        </td>
                        <td
                          className={`py-2.5 px-3 font-mono font-medium whitespace-nowrap ${
                            sr.authorizationStatus === 'AUTHORIZED'
                              ? 'text-emerald-700'
                              : sr.authorizationStatus === 'REJECTED'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {sr.authorizationStatus}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Specimen Collection Tasks */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">Specimen Collection Queue</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 font-medium">Barcode</th>
                    <th className="py-2 px-3 font-medium">Patient & Panel</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.specimenTasks.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No specimen tasks queued yet.
                      </td>
                    </tr>
                  ) : (
                    snapshot.specimenTasks.map((task) => {
                      const next = NEXT_STATUS[task.status];
                      const vgId =
                        vgIdByServiceRequestId.get(task.serviceRequestId) ??
                        vgIdByPatientName.get(task.patientName);
                      return (
                        <tr key={task.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-medium text-slate-800">
                            {task.barcode}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">
                              {task.patientName}
                              {vgId ? (
                                <span className="ml-1.5 font-mono text-[11px] text-teal-800">{vgId}</span>
                              ) : null}
                            </div>
                            <div className="text-slate-500">{task.testNames.join(', ')}</div>
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono font-medium whitespace-nowrap ${
                              task.status === 'RESULT_READY'
                                ? 'text-emerald-700'
                                : 'text-teal-700'
                            }`}
                          >
                            {task.status}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {next ? (
                              <button
                                type="button"
                                onClick={() => handleAdvanceSpecimen(task)}
                                disabled={busy}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                              >
                                Mark {next.replace(/_/g, ' ')}
                              </button>
                            ) : (
                              <span className="text-slate-400 font-mono">Locked</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Pharmacy & Medical Supplies Inventory */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 vg-panel p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pharmacy & Diagnostic Supplies Ledger
            </h2>
            <p className="text-xs text-slate-500">
              Batch-tracked stock balances and reorder alerts for {snapshot.facility.name}
            </p>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">SKU</th>
                  <th className="py-2.5 px-3 font-medium">Item & Batch</th>
                  <th className="py-2.5 px-3 font-medium">Expiry</th>
                  <th className="py-2.5 px-3 font-medium text-right">On Hand</th>
                  <th className="py-2.5 px-3 font-medium text-right">Reorder At</th>
                  <th className="py-2.5 px-3 font-medium">Stock State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.inventory.map((item) => {
                  const low = item.quantityOnHand <= item.reorderLevel;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono text-slate-600">{item.itemCode}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-slate-500 font-mono">
                          {item.category} · {item.batchNumber}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                        {item.expiryDate}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                        {item.quantityOnHand} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-500">
                        {item.reorderLevel}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                          low ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {low ? 'Reorder Required' : 'Healthy'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-4 vg-panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <PackagePlus className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Record Receipt / Adjustment
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            Authorized for Pharmacist, Inventory Manager, or Admin. Adjustments of -20 units or more
            require Admin approval.
          </p>
          <form onSubmit={handleStockSubmit} className="space-y-3">
            <div>
              <label htmlFor="inv-sku" className="block text-xs font-medium text-slate-700 mb-1">
                Inventory Item
              </label>
              <select
                id="inv-sku"
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {snapshot.inventory.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.itemCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inv-delta" className="block text-xs font-medium text-slate-700 mb-1">
                Quantity Delta (+ receipt / - issue or write-off)
              </label>
              <input
                id="inv-delta"
                type="number"
                value={quantityDelta}
                onChange={(e) => setQuantityDelta(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inv-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Reason / GRN Reference
              </label>
              <input
                id="inv-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              Commit Stock Movement
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
