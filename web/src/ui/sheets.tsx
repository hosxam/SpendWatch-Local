import { ClipboardPaste } from 'lucide-react';
import { ReactNode, createContext, useContext, useState } from 'react';
import * as A from '../core/actions';
import {
  fromDateInput,
  fromDateTimeInput,
  money,
  parseAmountInput,
  toDateInput,
  toDateTimeInput,
} from '../core/format';
import * as L from '../core/logic';
import { ParsedTransaction, parsePastedMessage } from '../core/parser';
import { ALL_TYPES, NO_REMINDER, TYPE_LABELS } from '../core/types';
import { store, useStore } from '../store';
import { AmountField, Confirm, DateField, FormError, Segmented, SelectField, Sheet, Switch, TextField } from './kit';

export type SheetSpec =
  | { kind: 'tx-new'; prefill?: ParsedTransaction }
  | { kind: 'tx-edit'; id: number }
  | { kind: 'paste' }
  | { kind: 'income' }
  | { kind: 'budget'; id: number }
  | { kind: 'goal'; id: number }
  | { kind: 'goal-move'; id: number; withdraw: boolean }
  | { kind: 'bill'; id: number }
  | { kind: 'commitment'; id: number }
  | { kind: 'balance' }
  | { kind: 'salary'; monthKey: string | null }
  | { kind: 'cycle-day' }
  | { kind: 'confirm'; title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void };

export const UiContext = createContext<{ open: (spec: SheetSpec) => void; close: () => void }>({
  open: () => {},
  close: () => {},
});

export function useUi() {
  return useContext(UiContext);
}

/** Runs a store action; returns the error text to show, or '' on success. */
function attempt(action: () => void): string {
  try {
    action();
    return '';
  } catch (e) {
    if (e instanceof A.UserError) return e.message;
    throw e;
  }
}

function Footer(props: { onCancel: () => void; submitLabel: string; onDelete?: () => void }) {
  return (
    <>
      {props.onDelete && (
        <button type="button" className="btn btn-danger" onClick={props.onDelete}>
          Delete
        </button>
      )}
      <button type="button" className="btn btn-secondary" onClick={props.onCancel}>
        Cancel
      </button>
      <button type="submit" className="btn btn-primary">
        {props.submitLabel}
      </button>
    </>
  );
}

export function SheetHost(props: { spec: SheetSpec; onClose: () => void }) {
  const { spec, onClose } = props;
  switch (spec.kind) {
    case 'tx-new':
      return <NewTransactionSheet prefill={spec.prefill} onClose={onClose} />;
    case 'tx-edit':
      return <EditTransactionSheet id={spec.id} onClose={onClose} />;
    case 'paste':
      return <PasteSheet onClose={onClose} />;
    case 'income':
      return <IncomeSheet onClose={onClose} />;
    case 'budget':
      return <BudgetSheet id={spec.id} onClose={onClose} />;
    case 'goal':
      return <GoalSheet id={spec.id} onClose={onClose} />;
    case 'goal-move':
      return <GoalMoveSheet id={spec.id} withdraw={spec.withdraw} onClose={onClose} />;
    case 'bill':
      return <BillSheet id={spec.id} onClose={onClose} />;
    case 'commitment':
      return <CommitmentSheet id={spec.id} onClose={onClose} />;
    case 'balance':
      return <BalanceSheet onClose={onClose} />;
    case 'salary':
      return <SalarySheet monthKey={spec.monthKey} onClose={onClose} />;
    case 'cycle-day':
      return <CycleDaySheet onClose={onClose} />;
    case 'confirm':
      return (
        <Confirm
          title={spec.title}
          message={spec.message}
          confirmLabel={spec.confirmLabel}
          danger={spec.danger}
          onClose={onClose}
          onConfirm={() => {
            spec.onConfirm();
            onClose();
          }}
        />
      );
  }
}

// ---------- Transactions ----------

function NewTransactionSheet(props: { prefill?: ParsedTransaction; onClose: () => void }) {
  const s = useStore();
  const p = props.prefill;
  const categories = L.categoryNames(s.tables);
  const tracked = L.getTrackedBalance(s.tables);
  const banks = ['Manual', ...L.bankSourceChoices(s.tables).filter((b) => b !== 'Manual')];
  const [merchant, setMerchant] = useState(p?.merchant ?? '');
  const [amount, setAmount] = useState(p ? String(p.amount) : '');
  const [category, setCategory] = useState(() => {
    if (!p) return categories.includes('General') ? 'General' : categories[0];
    const learned = L.isSpendingType(p.transaction_type) ? L.getLearnedCategory(s.tables, p.bank_source, p.merchant) : null;
    const wanted = learned ?? p.category;
    return categories.includes(wanted) ? wanted : categories[0];
  });
  const [type, setType] = useState(p?.transaction_type ?? 'card_purchase');
  const [bank, setBank] = useState(() => {
    if (p) return banks.includes(p.bank_source) ? p.bank_source : 'Manual';
    return tracked && tracked.bankSource !== '' && banks.includes(tracked.bankSource) ? tracked.bankSource : 'Manual';
  });
  const [when, setWhen] = useState(() => toDateTimeInput(Date.now()));
  // Until the date is edited, the entry is stamped with the exact moment it is saved.
  const [whenEdited, setWhenEdited] = useState(false);
  const [errors, setErrors] = useState<{ amount?: string; when?: string; form?: string }>({});
  const [duplicate, setDuplicate] = useState(false);

  // Picking a type keeps the category sensible for non-spending entries.
  const changeType = (next: string) => {
    setType(next);
    if (next === 'income' && categories.includes('Income')) setCategory('Income');
    else if (next === 'refund' && categories.includes('Refunds')) setCategory('Refunds');
    else if (next === 'transfer_sent' && categories.includes('Transfers')) setCategory('Transfers');
    else if (['Income', 'Refunds', 'Transfers'].includes(category)) setCategory(categories.includes('General') ? 'General' : categories[0]);
  };

  const save = (allowDuplicate: boolean) => {
    const value = parseAmountInput(amount);
    const timestamp = whenEdited ? fromDateTimeInput(when) : Date.now();
    const next: typeof errors = {};
    if (!Number.isFinite(value) || value <= 0) next.amount = 'Enter an amount above zero.';
    if (!Number.isFinite(timestamp)) next.when = 'Pick a date and time.';
    else if (timestamp > Date.now() + 60_000) next.when = 'The date cannot be in the future.';
    setErrors(next);
    if (next.amount || next.when) return;
    let id = 0;
    const error = attempt(() => {
      id = store.run((b) =>
        A.insertTransaction(
          b,
          {
            amount: value,
            currency: p?.currency ?? 'AED',
            merchant: merchant.trim() === '' ? 'Manual entry' : merchant.trim(),
            timestamp,
            bank_source: bank,
            raw_message: p?.raw_message ?? 'Manual transaction',
            category,
            transaction_type: type,
          },
          allowDuplicate,
        ),
      );
    });
    if (error) return setErrors({ form: error });
    if (id === -1) return setDuplicate(true);
    store.toast('Transaction added.', 'pos');
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={p ? 'Review transaction' : 'Add transaction'}
        onClose={props.onClose}
        onSubmit={() => save(false)}
        footer={<Footer onCancel={props.onClose} submitLabel="Add" />}
      >
        {p && <p className="quote">{p.raw_message}</p>}
        <AmountField label={p && p.currency !== 'AED' ? `Amount (${p.currency})` : 'Amount'} value={amount} onChange={setAmount} error={errors.amount} autoFocus={!p} />
        <TextField label="Merchant or description" value={merchant} onChange={setMerchant} placeholder="e.g. Carrefour" />
        <SelectField label="Type" value={type} onChange={changeType} options={ALL_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} />
        <SelectField label="Category" value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} />
        <SelectField
          label="Account"
          value={bank}
          onChange={setBank}
          options={banks.map((b) => ({ value: b, label: b }))}
          hint="Only entries for the tracked account change your tracked balance."
        />
        <DateField
          label="Date and time"
          value={when}
          onChange={(v) => {
            setWhen(v);
            setWhenEdited(true);
          }}
          withTime
          error={errors.when}
        />
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {duplicate && (
        <Confirm
          title="Already recorded?"
          message="A transaction with the same account, amount and merchant was recorded within ten minutes of this one. Add it again only if it is a separate payment."
          confirmLabel="Add anyway"
          onClose={() => setDuplicate(false)}
          onConfirm={() => {
            setDuplicate(false);
            save(true);
          }}
        />
      )}
    </>
  );
}

function EditTransactionSheet(props: { id: number; onClose: () => void }) {
  const s = useStore();
  const t = s.tables.transactions.find((x) => x.id === props.id);
  const baseCategories = L.categoryNames(s.tables);
  const [category, setCategory] = useState(t?.category ?? 'General');
  const [type, setType] = useState(t?.transaction_type ?? 'card_purchase');
  const [ignored, setIgnored] = useState(!!t?.is_ignored);
  const [remember, setRemember] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  if (!t) return null;
  // A category whose envelope was deleted stays selectable so it is not silently changed.
  const categories = baseCategories.includes(t.category) ? baseCategories : [t.category, ...baseCategories];
  const types: string[] = (ALL_TYPES as readonly string[]).includes(t.transaction_type) ? [...ALL_TYPES] : [t.transaction_type, ...ALL_TYPES];
  const canLearn = L.isSpendingType(type) && !ignored && L.isSpecificMerchant(t.merchant) && L.canLearnCategory(category);

  const save = () => {
    const message = attempt(() =>
      store.run((b) => A.updateTransactionAndLearn(b, t.id, { category, transaction_type: type, is_ignored: ignored, remember })),
    );
    if (message) return setError(message);
    store.toast(remember && canLearn ? `Saved. ${t.merchant} will go to ${category} next time.` : 'Saved.', 'pos');
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={t.merchant}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={() => setConfirmDelete(true)} />}
      >
        <div className="spread">
          <span className="num" style={{ fontSize: 'var(--t-title)', fontWeight: 600 }}>
            {money(t.amount, t.currency)}
          </span>
          <span className="small muted">{t.bank_source}</span>
        </div>
        {t.raw_message !== '' && <p className="quote">{t.raw_message}</p>}
        <SelectField label="Category" value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} />
        <SelectField label="Type" value={type} onChange={setType} options={types.map((x) => ({ value: x, label: TYPE_LABELS[x] ?? x }))} />
        <Switch label="Leave out of totals" description="Keeps the record but ignores it in spending, budgets and balance." checked={ignored} onChange={setIgnored} />
        <Switch
          label="Remember this merchant"
          description={
            canLearn
              ? `Future ${t.bank_source} payments at ${t.merchant} go to ${category}. Stays on this device.`
              : 'Only applies to spending at a named merchant.'
          }
          checked={remember && canLearn}
          onChange={setRemember}
        />
        <FormError text={error} />
      </Sheet>
      {confirmDelete && (
        <Confirm
          title="Delete this transaction?"
          message={`${money(t.amount, t.currency)} at ${t.merchant} will be removed from history and totals. This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteTransaction(b, t.id));
            store.toast('Transaction deleted.');
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

function PasteSheet(props: { onClose: () => void }) {
  const ui = useUi();
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const read = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim() === '') setError('The clipboard is empty. Copy the bank message first.');
      else {
        setText(clip);
        setError('');
      }
    } catch {
      setError('Clipboard access was not allowed. Paste the message into the box instead.');
    }
  };

  const submit = () => {
    if (text.trim() === '') return setError('Paste the bank message first.');
    const parsed = parsePastedMessage(text);
    if (!parsed) {
      return setError('That does not look like a completed bank transaction. One-time codes, declined payments and balance-only messages are skipped. You can add it by hand instead.');
    }
    ui.open({ kind: 'tx-new', prefill: parsed });
  };

  return (
    <Sheet
      title="Paste a bank message"
      onClose={props.onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Read message
          </button>
        </>
      }
    >
      <p className="sheet-lead">Copy the SMS from your bank and paste it here. It is read on this device only.</p>
      <div className="field">
        <label className="field-label" htmlFor="paste-box">
          Bank message
        </label>
        <textarea
          id="paste-box"
          className="textarea"
          value={text}
          maxLength={2000}
          placeholder="Dear Customer, Debit Card Purchase of AED…"
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
        />
      </div>
      {typeof navigator !== 'undefined' && navigator.clipboard && 'readText' in navigator.clipboard && (
        <button type="button" className="btn btn-secondary" onClick={read}>
          <ClipboardPaste size={18} aria-hidden="true" />
          Paste from clipboard
        </button>
      )}
      <FormError text={error} />
    </Sheet>
  );
}

// ---------- Income ----------

function IncomeSheet(props: { onClose: () => void }) {
  const s = useStore();
  const current = L.getMonthlyIncome(s.tables);
  const [value, setValue] = useState(current > 0 ? current.toFixed(2) : '');
  const [error, setError] = useState('');
  const save = () => {
    const n = value.trim() === '' ? 0 : parseAmountInput(value);
    if (!Number.isFinite(n) || n < 0) return setError('Enter your monthly take-home pay, or leave it empty to clear it.');
    const message = attempt(() => store.run((b) => A.setMonthlyIncome(b, n)));
    if (message) return setError(message);
    props.onClose();
  };
  return (
    <Sheet title="Monthly income" onClose={props.onClose} onSubmit={save} footer={<Footer onCancel={props.onClose} submitLabel="Save" />}>
      <p className="sheet-lead">Your take-home pay per month. It powers the safe-to-spend number and the month-end forecast, and never leaves this device.</p>
      <AmountField label="Take-home pay per month" value={value} onChange={setValue} error={error} autoFocus />
    </Sheet>
  );
}

// ---------- Envelopes ----------

function BudgetSheet(props: { id: number; onClose: () => void }) {
  const s = useStore();
  const existing = s.tables.budgets.find((b) => b.id === props.id);
  const [name, setName] = useState(existing?.name ?? '');
  const [amount, setAmount] = useState(existing ? existing.monthly_amount.toFixed(2) : '');
  const [mode, setMode] = useState<'plain' | 'rollover' | 'sinking'>(existing?.is_sinking ? 'sinking' : existing?.rollover_enabled ? 'rollover' : 'plain');
  const [showSpent, setShowSpent] = useState<'left' | 'used'>(existing?.progress_mode ? 'used' : 'left');
  const [errors, setErrors] = useState<{ name?: string; amount?: string; form?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const next: typeof errors = {};
    const n = amount.trim() === '' ? 0 : parseAmountInput(amount);
    if (name.trim() === '') next.name = 'Give the envelope a name.';
    if (!Number.isFinite(n) || n < 0) next.amount = 'Enter a monthly amount, or leave it empty.';
    setErrors(next);
    if (next.name || next.amount) return;
    const message = attempt(() =>
      store.run((b) =>
        A.saveBudget(b, { id: existing?.id ?? 0, name, monthly_amount: n, rollover: mode !== 'plain', sinking: mode === 'sinking', showSpent: showSpent === 'used' }),
      ),
    );
    if (message) return setErrors({ form: message });
    props.onClose();
  };

  const modeHelp = {
    plain: 'Unused money does not carry over. Each cycle starts fresh.',
    rollover: 'Whatever is left at the end of a cycle is added to the next one.',
    sinking: 'Builds up month after month for a bigger future cost, and is held back from safe-to-spend.',
  }[mode];

  return (
    <>
      <Sheet
        title={existing ? 'Edit envelope' : 'New envelope'}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={existing ? () => setConfirmDelete(true) : undefined} />}
      >
        <TextField label="Name" value={name} onChange={setName} placeholder="e.g. Groceries" error={errors.name} autoFocus={!existing} maxLength={40} />
        <AmountField label="Monthly amount" value={amount} onChange={setAmount} error={errors.amount} />
        {existing && existing.carry_amount > 0 && <p className="small muted">Carried over from earlier cycles: {money(existing.carry_amount)}</p>}
        <Segmented
          label="At the end of each cycle"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'plain', label: 'Reset' },
            { value: 'rollover', label: 'Roll over' },
            { value: 'sinking', label: 'Sinking fund' },
          ]}
        />
        <p className="small muted" style={{ marginTop: -8 }}>
          {modeHelp}
        </p>
        <Segmented
          label="Ring shows"
          value={showSpent}
          onChange={setShowSpent}
          options={[
            { value: 'left', label: 'Percent left' },
            { value: 'used', label: 'Percent used' },
          ]}
        />
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {confirmDelete && existing && (
        <Confirm
          title={`Delete ${existing.name}?`}
          message="The envelope is removed. Its transactions stay in your history under the same category name."
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteBudget(b, existing.id));
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

function CycleDaySheet(props: { onClose: () => void }) {
  const s = useStore();
  const [day, setDay] = useState(String(L.getCycleStartDay(s.tables)));
  const save = () => {
    store.run((b, now) => A.setCycleStartDay(b, Number(day), now));
    props.onClose();
  };
  return (
    <Sheet title="Budget cycle start" onClose={props.onClose} onSubmit={save} footer={<Footer onCancel={props.onClose} submitLabel="Save" />}>
      <p className="sheet-lead">Pick the day your month really starts, such as payday. Envelopes and spending totals count from that day. Shorter months use their last day.</p>
      <SelectField
        label="Start each cycle on day"
        value={day}
        onChange={setDay}
        options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))}
      />
    </Sheet>
  );
}

// ---------- Savings goals ----------

function GoalSheet(props: { id: number; onClose: () => void }) {
  const s = useStore();
  const existing = s.tables.savings_goals.find((g) => g.id === props.id);
  const [name, setName] = useState(existing?.name ?? '');
  const [target, setTarget] = useState(existing ? existing.target_amount.toFixed(2) : '');
  const [initial, setInitial] = useState('');
  const [errors, setErrors] = useState<{ name?: string; target?: string; initial?: string; form?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const next: typeof errors = {};
    const t = parseAmountInput(target);
    const i = initial.trim() === '' ? 0 : parseAmountInput(initial);
    if (name.trim() === '') next.name = 'Give the goal a name.';
    if (!Number.isFinite(t) || t <= 0) next.target = 'Enter a target above zero.';
    if (!Number.isFinite(i) || i < 0) next.initial = 'Enter an amount, or leave it empty.';
    setErrors(next);
    if (next.name || next.target || next.initial) return;
    const message = attempt(() => store.run((b) => A.saveSavingsGoal(b, existing?.id ?? 0, name, t, i)));
    if (message) return setErrors({ form: message });
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={existing ? 'Edit savings goal' : 'New savings goal'}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={existing ? () => setConfirmDelete(true) : undefined} />}
      >
        <TextField label="Goal name" value={name} onChange={setName} placeholder="e.g. Emergency fund" error={errors.name} autoFocus={!existing} maxLength={40} />
        <AmountField label="Target" value={target} onChange={setTarget} error={errors.target} />
        {!existing && <AmountField label="Already saved (optional)" value={initial} onChange={setInitial} error={errors.initial} />}
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {confirmDelete && existing && (
        <Confirm
          title={`Delete ${existing.name}?`}
          message="Only the goal tracker is deleted. No bank transactions change."
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteSavingsGoal(b, existing.id));
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

function GoalMoveSheet(props: { id: number; withdraw: boolean; onClose: () => void }) {
  const s = useStore();
  const goal = s.tables.savings_goals.find((g) => g.id === props.id);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  if (!goal) return null;
  const save = () => {
    const n = parseAmountInput(value);
    if (!Number.isFinite(n) || n <= 0) return setError('Enter an amount above zero.');
    if (props.withdraw && n > goal.saved_amount + 0.00001) return setError(`This goal has ${money(goal.saved_amount)} saved.`);
    const message = attempt(() => store.run((b) => A.changeSavingsGoalBalance(b, goal.id, props.withdraw ? -n : n)));
    if (message) return setError(message);
    props.onClose();
  };
  return (
    <Sheet
      title={props.withdraw ? `Take out of ${goal.name}` : `Add to ${goal.name}`}
      onClose={props.onClose}
      onSubmit={save}
      footer={<Footer onCancel={props.onClose} submitLabel={props.withdraw ? 'Take out' : 'Add savings'} />}
    >
      <p className="sheet-lead">
        {money(goal.saved_amount)} saved of {money(goal.target_amount)}. This updates the goal tracker only. It does not move money or change your bank balance.
      </p>
      <AmountField label={props.withdraw ? 'Amount to take out' : 'Amount to add'} value={value} onChange={setValue} error={error} autoFocus />
    </Sheet>
  );
}

// ---------- Recurring bills ----------

function BillSheet(props: { id: number; onClose: () => void }) {
  const s = useStore();
  const existing = s.tables.recurring_bills.find((b) => b.id === props.id);
  const budgetNames = L.sortedBudgets(s.tables).map((b) => b.name);
  const categories = budgetNames.length > 0 ? budgetNames : ['General'];
  if (existing && !categories.includes(existing.category)) categories.unshift(existing.category);
  const [name, setName] = useState(existing?.name ?? '');
  const [amount, setAmount] = useState(existing ? existing.amount.toFixed(2) : '');
  const [day, setDay] = useState(String(existing?.due_day ?? 1));
  const [category, setCategory] = useState(existing?.category ?? (categories.includes('General') ? 'General' : categories[0]));
  const [active, setActive] = useState(existing ? !!existing.active : true);
  const [errors, setErrors] = useState<{ name?: string; amount?: string; form?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const next: typeof errors = {};
    const n = parseAmountInput(amount);
    if (name.trim() === '') next.name = 'Give the bill a name.';
    if (!Number.isFinite(n) || n <= 0) next.amount = 'Enter the bill amount.';
    setErrors(next);
    if (next.name || next.amount) return;
    const message = attempt(() => store.run((b) => A.saveRecurringBill(b, { id: existing?.id ?? 0, name, amount: n, due_day: Number(day), category, active })));
    if (message) return setErrors({ form: message });
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={existing ? 'Edit recurring bill' : 'Add recurring bill'}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={existing ? () => setConfirmDelete(true) : undefined} />}
      >
        <TextField label="Bill name" value={name} onChange={setName} placeholder="e.g. Rent" error={errors.name} autoFocus={!existing} maxLength={40} />
        <AmountField label="Amount each month" value={amount} onChange={setAmount} error={errors.amount} />
        <SelectField
          label="Due on day"
          value={day}
          onChange={setDay}
          options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` }))}
        />
        <SelectField label="Category" value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} />
        <Switch label="Active" description="Paused bills are not held back from safe-to-spend." checked={active} onChange={setActive} />
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {confirmDelete && existing && (
        <Confirm
          title={`Delete ${existing.name}?`}
          message="The bill is removed from your commitments. Past transactions are not affected."
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteRecurringBill(b, existing.id));
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

// ---------- Planned one-time payments ----------

function CommitmentSheet(props: { id: number; onClose: () => void }) {
  const s = useStore();
  const existing = s.tables.one_time_commitments.find((c) => c.id === props.id);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [amount, setAmount] = useState(existing ? existing.amount.toFixed(2) : '');
  const [due, setDue] = useState(() => {
    if (existing) return toDateInput(existing.due_at);
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return toDateInput(d.getTime());
  });
  const [remind, setRemind] = useState(String(existing?.remind_days ?? NO_REMINDER));
  const [errors, setErrors] = useState<{ title?: string; amount?: string; due?: string; form?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const next: typeof errors = {};
    const n = parseAmountInput(amount);
    const dueAt = fromDateInput(due);
    if (title.trim() === '') next.title = 'Give the payment a name.';
    if (!Number.isFinite(n) || n <= 0) next.amount = 'Enter the payment amount.';
    if (!Number.isFinite(dueAt)) next.due = 'Pick a due date.';
    setErrors(next);
    if (next.title || next.amount || next.due) return;
    const message = attempt(() => store.run((b, now) => A.saveCommitment(b, existing?.id ?? 0, title, n, dueAt, Number(remind), now)));
    if (message) return setErrors({ form: message });
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={existing ? 'Edit planned payment' : 'New planned payment'}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={existing ? () => setConfirmDelete(true) : undefined} />}
      >
        <TextField label="Payment name" value={title} onChange={setTitle} placeholder="e.g. Car insurance" error={errors.title} autoFocus={!existing} maxLength={60} />
        <AmountField label="Amount" value={amount} onChange={setAmount} error={errors.amount} />
        <DateField label="Due date" value={due} onChange={setDue} error={errors.due} />
        <SelectField
          label="Remind me"
          value={remind}
          onChange={setRemind}
          options={L.REMINDER_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
          hint={store.isNative ? 'A notification at 9:00 on the reminder day.' : 'Reminders are delivered by the Android app. In a browser this is saved but no notification is sent.'}
        />
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {confirmDelete && existing && (
        <Confirm
          title={`Delete ${existing.title}?`}
          message="The planned payment and its reminder are removed."
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteCommitment(b, existing.id));
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}

// ---------- Balance and salary ----------

const ALL_ACCOUNTS = '__all__';

function BalanceSheet(props: { onClose: () => void }) {
  const s = useStore();
  const old = L.getTrackedBalance(s.tables);
  const banks = L.bankSourceChoices(s.tables);
  const [value, setValue] = useState(old ? old.currentAmount.toFixed(2) : '');
  const [bank, setBank] = useState(old ? (old.bankSource === '' ? ALL_ACCOUNTS : banks.includes(old.bankSource) ? old.bankSource : ALL_ACCOUNTS) : 'Ruya');
  const [error, setError] = useState('');
  const save = () => {
    const n = parseAmountInput(value);
    if (!Number.isFinite(n)) return setError('Enter the balance shown by your bank.');
    const message = attempt(() => store.run((b, now) => A.setTrackedBalance(b, n, bank === ALL_ACCOUNTS ? '' : bank, now)));
    if (message) return setError(message);
    props.onClose();
  };
  return (
    <Sheet title={old ? 'Correct balance' : 'Set current balance'} onClose={props.onClose} onSubmit={save} footer={<Footer onCancel={props.onClose} submitLabel="Save" />}>
      <p className="sheet-lead">Enter what the account holds right now. From this moment, new transactions for that account move the balance. Earlier ones are never deducted twice.</p>
      <AmountField label="Balance right now" value={value} onChange={setValue} error={error} autoFocus allowNegative />
      <SelectField
        label="Account to track"
        value={bank}
        onChange={setBank}
        options={[{ value: ALL_ACCOUNTS, label: 'All AED accounts combined' }, ...banks.map((b) => ({ value: b, label: b }))]}
        hint="Switching accounts means entering that account's own balance."
      />
    </Sheet>
  );
}

function SalarySheet(props: { monthKey: string | null; onClose: () => void }) {
  const s = useStore();
  const previous = props.monthKey ? s.tables.salary_plans.find((p) => p.month_key === props.monthKey) : undefined;
  const income = L.getMonthlyIncome(s.tables);
  const [value, setValue] = useState(previous ? previous.amount.toFixed(2) : income > 0 ? income.toFixed(2) : '');
  const [date, setDate] = useState(toDateInput(previous ? previous.expected_date : Date.now()));
  const [errors, setErrors] = useState<{ amount?: string; date?: string; form?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = () => {
    const next: typeof errors = {};
    const n = parseAmountInput(value);
    const when = fromDateInput(date);
    if (!Number.isFinite(n) || n <= 0) next.amount = 'Enter the expected salary.';
    if (!Number.isFinite(when)) next.date = 'Pick the expected date.';
    setErrors(next);
    if (next.amount || next.date) return;
    const message = attempt(() => store.run((b, now) => A.saveSalaryPlan(b, when, n, previous?.month_key ?? null, now)));
    if (message) return setErrors({ form: message });
    props.onClose();
  };

  return (
    <>
      <Sheet
        title={previous ? 'Edit expected salary' : 'Plan a salary date'}
        onClose={props.onClose}
        onSubmit={save}
        footer={<Footer onCancel={props.onClose} submitLabel="Save" onDelete={previous ? () => setConfirmDelete(true) : undefined} />}
      >
        <p className="sheet-lead">One entry per calendar month. An expected salary is a plan only: it never adds money to your balance.</p>
        <AmountField label="Expected salary" value={value} onChange={setValue} error={errors.amount} autoFocus={!previous} />
        <DateField label="Expected date" value={date} onChange={setDate} error={errors.date} hint={previous?.status === 'received' ? 'Saving sets this month back to expected.' : undefined} />
        <FormError text={errors.form ?? ''} />
      </Sheet>
      {confirmDelete && previous && (
        <Confirm
          title="Delete this salary date?"
          message="The calendar entry is removed. No transactions or balances change."
          confirmLabel="Delete"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            store.run((b) => A.deleteSalaryPlan(b, previous.month_key));
            setConfirmDelete(false);
            props.onClose();
          }}
        />
      )}
    </>
  );
}
