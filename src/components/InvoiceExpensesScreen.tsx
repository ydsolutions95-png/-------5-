import React, { useMemo, useState } from 'react';
import { Calculator, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import {
  InvoiceExpenseCalcMode,
  InvoiceExpenseConfig,
  InvoiceExpenseTier,
  SystemSettings,
} from '../types/accounting';
import { DEFAULT_INVOICE_EXPENSE_CONFIGS } from '../data/erpSeeds';
import { calculateConfiguredExpenseAmount } from '../core/accountingEngine';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface InvoiceExpensesScreenProps {
  settings: SystemSettings;
  canManage: boolean;
  onSaveSettings: (next: SystemSettings) => void | Promise<void>;
}

const CALC_MODE_OPTIONS: { value: InvoiceExpenseCalcMode; label: string; sublabel: string }[] = [
  { value: 'manual', label: 'يدوي في الفاتورة', sublabel: 'يدخل المستخدم المبلغ مباشرة في كل فاتورة' },
  { value: 'percent_of_invoice', label: 'نسبة من قيمة الفاتورة (%)', sublabel: 'يُحسب كنسبة مئوية من إجمالي المبيعات' },
  { value: 'per_unit', label: 'مبلغ ثابت لكل وحدة', sublabel: 'يُضرب في إجمالي الكمية (العدد)' },
  { value: 'tiered', label: 'قيمة متدرجة (شرائح)', sublabel: 'يُحسب حسب شرائح الكمية أو قيمة الفاتورة' },
];

const TIER_BASIS_OPTIONS = [
  { value: 'qty', label: 'حسب إجمالي الكمية (الوحدات)' },
  { value: 'grossTotal', label: 'حسب إجمالي قيمة الفاتورة' },
];

export const InvoiceExpensesScreen: React.FC<InvoiceExpensesScreenProps> = ({
  settings,
  canManage,
  onSaveSettings,
}) => {
  const initialConfigs = useMemo<InvoiceExpenseConfig[]>(() => {
    const incoming = settings.invoiceExpenseConfigs;
    if (Array.isArray(incoming) && incoming.length > 0) {
      return DEFAULT_INVOICE_EXPENSE_CONFIGS.map((def) => {
        const hit = incoming.find((c) => c.key === def.key);
        return hit ? { ...def, ...hit, tiers: hit.tiers ? [...hit.tiers] : [] } : { ...def };
      });
    }
    return DEFAULT_INVOICE_EXPENSE_CONFIGS.map((d) => ({ ...d }));
  }, [settings.invoiceExpenseConfigs]);

  const [configs, setConfigs] = useState<InvoiceExpenseConfig[]>(initialConfigs);
  const [sampleGross, setSampleGross] = useState<number>(500000);
  const [sampleQty, setSampleQty] = useState<number>(120);
  const [savedFeedback, setSavedFeedback] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const updateConfig = (
    key: InvoiceExpenseConfig['key'],
    patch: Partial<InvoiceExpenseConfig>
  ) => {
    setConfigs((prev) =>
      prev.map((cfg) => (cfg.key === key ? { ...cfg, ...patch } : cfg))
    );
  };

  const addTier = (key: InvoiceExpenseConfig['key']) => {
    setConfigs((prev) =>
      prev.map((cfg) => {
        if (cfg.key !== key) return cfg;
        const tiers = cfg.tiers ? [...cfg.tiers] : [];
        const lastMax = tiers.length > 0 ? tiers[tiers.length - 1].maxVal ?? tiers[tiers.length - 1].minVal : 0;
        const newTier: InvoiceExpenseTier = {
          id: `tier-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          minVal: lastMax,
          maxVal: lastMax + 100,
          amount: 0,
        };
        return { ...cfg, tiers: [...tiers, newTier] };
      })
    );
  };

  const updateTier = (
    key: InvoiceExpenseConfig['key'],
    tierId: string,
    patch: Partial<InvoiceExpenseTier>
  ) => {
    setConfigs((prev) =>
      prev.map((cfg) => {
        if (cfg.key !== key) return cfg;
        return {
          ...cfg,
          tiers: (cfg.tiers || []).map((t) => (t.id === tierId ? { ...t, ...patch } : t)),
        };
      })
    );
  };

  const removeTier = (key: InvoiceExpenseConfig['key'], tierId: string) => {
    setConfigs((prev) =>
      prev.map((cfg) => {
        if (cfg.key !== key) return cfg;
        return {
          ...cfg,
          tiers: (cfg.tiers || []).filter((t) => t.id !== tierId),
        };
      })
    );
  };

  const handleSave = async () => {
    if (!canManage) return;
    setIsSaving(true);
    try {
      await onSaveSettings({
        ...settings,
        invoiceExpenseConfigs: configs,
      });
      setSavedFeedback('تم حفظ إعدادات مصروفات الفاتورة وتفعيلها في شاشة المبيعات.');
      setTimeout(() => setSavedFeedback(''), 3500);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setConfigs(DEFAULT_INVOICE_EXPENSE_CONFIGS.map((d) => ({ ...d, tiers: [] })));
    setSavedFeedback('');
  };

  const simulatedTotals = useMemo(() => {
    return configs.map((cfg) => ({
      key: cfg.key,
      name: cfg.name,
      calcMode: cfg.calcMode,
      amount: calculateConfiguredExpenseAmount(cfg, sampleGross, sampleQty, 0),
    }));
  }, [configs, sampleGross, sampleQty]);

  const simulatedSum = useMemo(
    () => simulatedTotals.reduce((sum, item) => sum + item.amount, 0),
    [simulatedTotals]
  );

  return (
    <div className="space-y-4 pb-8" dir="rtl">
      <div
        className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4"
        style={{
          backgroundColor: 'var(--erp-surface)',
          borderColor: 'var(--erp-border)',
        }}
      >
        <div>
          <h1 className="text-lg font-bold" style={{ color: 'var(--erp-text)' }}>
            مصروفات الفاتورة الخمسة
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--erp-text-soft)' }}>
            تخصيص مسميات مصروفات الفاتورة (أكياس، عمال، بوابة، نقد، حراسة) وآلية احتسابها التلقائي أو اليدوي.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canManage && (
            <>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors hover:opacity-90"
                style={{
                  backgroundColor: 'var(--erp-surface-2)',
                  borderColor: 'var(--erp-border-strong)',
                  color: 'var(--erp-text)',
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة الافتراضي</span>
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--erp-brand)',
                  color: 'var(--erp-brand-fg)',
                }}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {savedFeedback && (
        <div
          className="rounded-lg border px-4 py-2.5 text-xs font-medium"
          style={{
            backgroundColor: 'var(--erp-brand-soft)',
            borderColor: 'var(--erp-brand-border)',
            color: 'var(--erp-brand-text)',
          }}
        >
          {savedFeedback}
        </div>
      )}

      {/* Simulation Bar */}
      <div
        className="rounded-xl border p-4 space-y-3"
        style={{
          backgroundColor: 'var(--erp-surface)',
          borderColor: 'var(--erp-border)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4" style={{ color: 'var(--erp-brand-text)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--erp-text)' }}>
              معاينة الاحتساب الفوري للمصروفات
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span style={{ color: 'var(--erp-text-soft)' }}>قيمة فاتورة افتراضية:</span>
              <input
                type="number"
                min={0}
                value={sampleGross}
                onChange={(e) => setSampleGross(Math.max(0, Number(e.target.value) || 0))}
                className="w-28 h-8 px-2.5 rounded border text-left tabular-nums font-mono"
                style={{
                  backgroundColor: 'var(--erp-input-bg)',
                  borderColor: 'var(--erp-border-strong)',
                  color: 'var(--erp-text)',
                }}
              />
            </label>

            <label className="flex items-center gap-2">
              <span style={{ color: 'var(--erp-text-soft)' }}>إجمالي الكمية:</span>
              <input
                type="number"
                min={0}
                value={sampleQty}
                onChange={(e) => setSampleQty(Math.max(0, Number(e.target.value) || 0))}
                className="w-24 h-8 px-2.5 rounded border text-left tabular-nums font-mono"
                style={{
                  backgroundColor: 'var(--erp-input-bg)',
                  borderColor: 'var(--erp-border-strong)',
                  color: 'var(--erp-text)',
                }}
              />
            </label>

            <div className="font-bold tabular-nums" style={{ color: 'var(--erp-brand-text)' }}>
              إجمالي المحسوب تلقائياً: {simulatedSum.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t" style={{ borderColor: 'var(--erp-border)' }}>
          {simulatedTotals.map((s) => (
            <div
              key={s.key}
              className="rounded-lg border p-2.5"
              style={{
                backgroundColor: 'var(--erp-surface-2)',
                borderColor: 'var(--erp-border)',
              }}
            >
              <div className="text-[11px]" style={{ color: 'var(--erp-text-soft)' }}>
                {s.name}
              </div>
              <div className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--erp-text)' }}>
                {s.calcMode === 'manual' ? 'يدوي' : s.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Expense Configuration Table */}
      <div className="space-y-3">
        {configs.map((cfg, index) => (
          <div
            key={cfg.key}
            className="rounded-xl border p-4 space-y-3"
            style={{
              backgroundColor: 'var(--erp-surface)',
              borderColor: 'var(--erp-border)',
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--erp-text-soft)' }}>
                  0{index + 1}. الاسم المعتمد في الفاتورة (الافتراضي: {cfg.defaultLabel})
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={cfg.name}
                  onChange={(e) => updateConfig(cfg.key, { name: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--erp-input-bg)',
                    borderColor: 'var(--erp-border-strong)',
                    color: 'var(--erp-text)',
                  }}
                />
              </div>

              <div className="md:col-span-5">
                <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--erp-text-soft)' }}>
                  طريقة الاحتساب
                </label>
                <AutocompleteSelect
                  disabled={!canManage}
                  value={cfg.calcMode}
                  onChange={(nextMode) =>
                    updateConfig(cfg.key, {
                      calcMode: nextMode as InvoiceExpenseCalcMode,
                      tiers:
                        nextMode === 'tiered' && (!cfg.tiers || cfg.tiers.length === 0)
                          ? [{ id: `tier-${Date.now()}`, minVal: 0, maxVal: 100, amount: 0 }]
                          : cfg.tiers,
                    })
                  }
                  options={CALC_MODE_OPTIONS}
                />
              </div>

              <div className="md:col-span-4">
                {cfg.calcMode === 'manual' && (
                  <div className="h-9 flex items-center text-xs" style={{ color: 'var(--erp-text-soft)' }}>
                    يُترك التحرير يدوياً للمدخل في شاشة الفاتورة.
                  </div>
                )}

                {(cfg.calcMode === 'percent_of_invoice' || cfg.calcMode === 'per_unit') && (
                  <div>
                    <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--erp-text-soft)' }}>
                      {cfg.calcMode === 'percent_of_invoice' ? 'النسبة المئوية (%)' : 'المبلغ الثابت لكل وحدة'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={!canManage}
                      value={cfg.value}
                      onChange={(e) => updateConfig(cfg.key, { value: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full h-9 px-3 rounded-lg border text-sm text-left tabular-nums font-mono"
                      style={{
                        backgroundColor: 'var(--erp-input-bg)',
                        borderColor: 'var(--erp-border-strong)',
                        color: 'var(--erp-text)',
                      }}
                    />
                  </div>
                )}

                {cfg.calcMode === 'tiered' && (
                  <div>
                    <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--erp-text-soft)' }}>
                      أساس احتساب الشرائح
                    </label>
                    <AutocompleteSelect
                      disabled={!canManage}
                      value={cfg.tierBasis || 'qty'}
                      onChange={(v) => updateConfig(cfg.key, { tierBasis: v as 'qty' | 'grossTotal' })}
                      options={TIER_BASIS_OPTIONS}
                    />
                  </div>
                )}
              </div>
            </div>

            {cfg.calcMode === 'tiered' && (
              <div
                className="pt-3 border-t space-y-2"
                style={{ borderColor: 'var(--erp-border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: 'var(--erp-text-muted)' }}>
                    شرائح القيم المتدرجة ({cfg.tierBasis === 'grossTotal' ? 'قيمة الفاتورة' : 'الكمية'})
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => addTier(cfg.key)}
                      className="px-2.5 py-1 rounded border text-xs font-medium flex items-center gap-1"
                      style={{
                        backgroundColor: 'var(--erp-surface-2)',
                        borderColor: 'var(--erp-border-strong)',
                        color: 'var(--erp-brand-text)',
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة شريحة</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr style={{ backgroundColor: 'var(--erp-table-head)', color: 'var(--erp-table-head-text)' }}>
                        <th className="p-2 text-right font-semibold border" style={{ borderColor: 'var(--erp-border)' }}>
                          من (الحد الأدنى)
                        </th>
                        <th className="p-2 text-right font-semibold border" style={{ borderColor: 'var(--erp-border)' }}>
                          إلى (اتركه فارغاً للمفتوح)
                        </th>
                        <th className="p-2 text-right font-semibold border" style={{ borderColor: 'var(--erp-border)' }}>
                          مبلغ المصروف
                        </th>
                        <th className="p-2 text-center font-semibold border w-14" style={{ borderColor: 'var(--erp-border)' }}>
                          حذف
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(cfg.tiers || []).map((tier) => (
                        <tr key={tier.id}>
                          <td className="p-1.5 border" style={{ borderColor: 'var(--erp-border)' }}>
                            <input
                              type="number"
                              min={0}
                              disabled={!canManage}
                              value={tier.minVal}
                              onChange={(e) =>
                                updateTier(cfg.key, tier.id, { minVal: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="w-full h-8 px-2 rounded border tabular-nums font-mono text-left"
                              style={{
                                backgroundColor: 'var(--erp-input-bg)',
                                borderColor: 'var(--erp-border)',
                                color: 'var(--erp-text)',
                              }}
                            />
                          </td>
                          <td className="p-1.5 border" style={{ borderColor: 'var(--erp-border)' }}>
                            <input
                              type="number"
                              min={0}
                              disabled={!canManage}
                              placeholder="مفتوح"
                              value={tier.maxVal === null || tier.maxVal === undefined ? '' : tier.maxVal}
                              onChange={(e) =>
                                updateTier(cfg.key, tier.id, {
                                  maxVal: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full h-8 px-2 rounded border tabular-nums font-mono text-left"
                              style={{
                                backgroundColor: 'var(--erp-input-bg)',
                                borderColor: 'var(--erp-border)',
                                color: 'var(--erp-text)',
                              }}
                            />
                          </td>
                          <td className="p-1.5 border" style={{ borderColor: 'var(--erp-border)' }}>
                            <input
                              type="number"
                              min={0}
                              disabled={!canManage}
                              value={tier.amount}
                              onChange={(e) =>
                                updateTier(cfg.key, tier.id, { amount: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="w-full h-8 px-2 rounded border tabular-nums font-mono text-left font-semibold"
                              style={{
                                backgroundColor: 'var(--erp-input-bg)',
                                borderColor: 'var(--erp-border)',
                                color: 'var(--erp-text)',
                              }}
                            />
                          </td>
                          <td className="p-1.5 border text-center" style={{ borderColor: 'var(--erp-border)' }}>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => removeTier(cfg.key, tier.id)}
                                className="p-1.5 rounded text-rose-600 hover:bg-rose-500/10"
                                aria-label="حذف الشريحة"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
