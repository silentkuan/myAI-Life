import React, { useState } from 'react';
import { X, RefreshCw, Loader2, Pencil } from 'lucide-react';
import type { StockPosition } from '../types';

// 一只股票的价格：看各来源、单独刷新（网站 + Claude）、或自己填
interface StockPriceSheetProps {
    pos: StockPosition;
    t: Record<string, string>;
    statusLabel: string;
    asOfLabel: string;
    refreshing: boolean;
    onRefresh: () => void;
    onSaveManual: (price: number) => void;
    onClose: () => void;
}

const SOURCE_NAMES: Record<string, string> = {
    yahoo_chart: 'Yahoo Finance',
    claude: 'Claude',
    manual: '✍️',
    klsescreener: 'KLSE Screener',
    i3investor_regex: 'i3investor',
};
const sourceName = (s: string) => SOURCE_NAMES[s] ?? (s.startsWith('nasdaq') ? 'Nasdaq' : s.startsWith('stockanalysis') ? 'StockAnalysis' : s);

const StockPriceSheet: React.FC<StockPriceSheetProps> = ({ pos, t, statusLabel, asOfLabel, refreshing, onRefresh, onSaveManual, onClose }) => {
    const [value, setValue] = useState(pos.currentPrice > 0 ? String(pos.currentPrice) : '');
    const parsed = Number(value);
    const valid = value.trim() !== '' && Number.isFinite(parsed) && parsed > 0;

    return (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-end sm:items-center justify-center sm:p-4 animate-fade-in backdrop-blur-sm" onClick={onClose}>
            <div className="bg-white w-full max-w-sm rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4 animate-fade-in-up" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">{pos.symbol} · {t.price}</h3>
                        <div className="text-2xl font-bold text-gray-900 mt-1">
                            {pos.currentPrice > 0 ? `${pos.currency} ${pos.currentPrice.toFixed(pos.currentPrice < 1 ? 3 : 2)}` : '—'}
                        </div>
                        <div className="text-xs text-gray-500 mt-0.5">{statusLabel}{asOfLabel ? ` · ${asOfLabel}` : ''}</div>
                    </div>
                    <button onClick={onClose} className="p-2 -m-1 text-gray-400 hover:text-gray-700 rounded-full" aria-label="Close"><X size={20} /></button>
                </div>

                {pos.priceNote && <div className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{pos.priceNote}</div>}

                {!!pos.priceSources?.length && (
                    <div>
                        <div className="text-xs font-bold text-gray-500 mb-1.5">{t.price_sources}</div>
                        <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                            {pos.priceSources.map((s, i) => (
                                <div key={i} className="flex justify-between px-3 py-1.5 text-sm">
                                    <span className="text-gray-600">{sourceName(s.source)}</span>
                                    <span className="font-bold text-gray-800">{s.price}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <button onClick={onRefresh} disabled={refreshing}
                    className="w-full py-3 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60">
                    {refreshing ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
                    {refreshing ? t.refreshing_prices : t.refresh_this_stock}
                </button>

                <div>
                    <div className="text-xs font-bold text-gray-500 mb-1.5 flex items-center gap-1"><Pencil size={12} />{t.enter_price_manually}</div>
                    <div className="flex gap-2">
                        <div className="flex-1 flex items-center border border-gray-200 rounded-xl px-3 focus-within:border-blue-300">
                            <span className="text-xs text-gray-400 mr-2">{pos.currency}</span>
                            <input type="number" inputMode="decimal" step="any" min="0" value={value} onChange={e => setValue(e.target.value)}
                                className="flex-1 min-w-0 py-2.5 bg-transparent outline-none font-bold text-gray-800" />
                        </div>
                        <button onClick={() => valid && onSaveManual(parsed)} disabled={!valid}
                            className="px-4 rounded-xl bg-gray-900 text-white text-sm font-bold disabled:opacity-40">{t.save_price}</button>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1.5">{t.manual_price_hint}</p>
                </div>
            </div>
        </div>
    );
};

export default StockPriceSheet;
