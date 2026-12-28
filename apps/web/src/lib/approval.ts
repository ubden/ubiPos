import { create } from 'zustand';

interface Ask {
  permission: string;
  resolve: (token: string | null | undefined) => void;
}
export const useApproval = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** Yetki yetmeyince yönetici PIN'i sorar. null: vazgeçildi, undefined: bu yetki onayla açılamaz. */
export function askApproval(permission: string): Promise<string | null | undefined> {
  return new Promise((resolve) => {
    useApproval.getState().ask?.resolve(null);
    useApproval.setState({ ask: { permission, resolve: (v) => {
      useApproval.setState({ ask: null });
      resolve(v);
    } } });
  });
}
