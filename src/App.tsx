/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AskShopView } from './components/AskShopView';
import { BillsView } from './components/BillsView';
import { ConfirmModal } from './components/ConfirmModal';
import { DashboardView } from './components/DashboardView';
import { ExpensesView } from './components/ExpensesView';
import { InventoryView } from './components/InventoryView';
import { Layout } from './components/Layout';
import { PurchasesView } from './components/PurchasesView';
import { ReportsView } from './components/ReportsView';
import { SalesView } from './components/SalesView';
import { UdhaarView } from './components/UdhaarView';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import {
  hydrateShopStateFromIndexedDB,
  loadShopState,
  resetShopStateToDemo,
  saveShopState,
} from './storage/shopStore';
import { NavSection, ShopState } from './types';

export default function App() {
  const [state, setState] = useState<ShopState>(() => loadShopState());
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState<string | undefined>(
    undefined
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    hydrateShopStateFromIndexedDB().then((idbState) => {
      if (cancelled || !idbState) return;
      setState((current) => {
        if (current.memories.length === 0 && idbState.memories.length > 0) {
          const merged: ShopState = { ...current, memories: idbState.memories };
          saveShopState(merged);
          return merged;
        }
        return current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const handleStateUpdated = (nextState: ShopState, message: string) => {
    setState(nextState);
    setToastMessage(message);
  };

  const handleOpenBill = (billId: string) => {
    setSelectedBillId(billId);
    setActiveSection('bills');
  };

  const handleLaunchVoiceWithSample = (sampleTranscript?: string) => {
    setPendingVoiceTranscript(sampleTranscript);
    setActiveSection('voice');
  };

  const handleConfirmResetDemo = () => {
    const fresh = resetShopStateToDemo();
    setState(fresh);
    setSelectedBillId(null);
    setResetConfirmOpen(false);
    setActiveSection('home');
    setToastMessage('Demo shop data has been reset to initial sample records.');
  };

  return (
    <>
      <Layout
        activeSection={activeSection}
        onNavigate={setActiveSection}
        shopName={state.shopName}
        toastMessage={toastMessage}
        onDismissToast={() => setToastMessage(null)}
        onRequestResetDemo={() => setResetConfirmOpen(true)}
      >
        {activeSection === 'home' && (
          <DashboardView
            state={state}
            onNavigate={setActiveSection}
            onLaunchVoiceWithSample={handleLaunchVoiceWithSample}
            onOpenBill={handleOpenBill}
          />
        )}

        {activeSection === 'voice' && (
          <VoiceAssistantView
            state={state}
            initialTranscript={pendingVoiceTranscript}
            onConsumeInitialTranscript={() => setPendingVoiceTranscript(undefined)}
            onStateUpdated={handleStateUpdated}
            onOpenBill={handleOpenBill}
          />
        )}

        {activeSection === 'sales' && (
          <SalesView
            state={state}
            onStateUpdated={handleStateUpdated}
            onOpenBill={handleOpenBill}
          />
        )}

        {activeSection === 'bills' && (
          <BillsView
            state={state}
            selectedBillId={selectedBillId}
            onSelectBill={setSelectedBillId}
          />
        )}

        {activeSection === 'udhaar' && (
          <UdhaarView state={state} onStateUpdated={handleStateUpdated} />
        )}

        {activeSection === 'inventory' && (
          <InventoryView state={state} onStateUpdated={handleStateUpdated} />
        )}

        {activeSection === 'purchases' && (
          <PurchasesView state={state} onStateUpdated={handleStateUpdated} />
        )}

        {activeSection === 'expenses' && (
          <ExpensesView state={state} onStateUpdated={handleStateUpdated} />
        )}

        {activeSection === 'reports' && <ReportsView state={state} />}

        {activeSection === 'ask' && <AskShopView state={state} />}
      </Layout>

      <ConfirmModal
        open={resetConfirmOpen}
        title="Reset Demo Data?"
        description="This will replace all locally saved sales, bills, udhaar balances, purchases, expenses, and stock counts with the initial DukaanSaathi Demo Store records. This cannot be undone."
        confirmLabel="Yes, Reset Demo Data"
        cancelLabel="Keep My Data"
        tone="danger"
        onConfirm={handleConfirmResetDemo}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </>
  );
}
