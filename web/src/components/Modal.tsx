/**
 * 弹窗系统：Alert / Confirm（Promise 化）
 */
import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

interface ModalState {
  title: string;
  message: string;
  type: 'alert' | 'confirm';
  resolve: (v: boolean) => void;
}

const ModalContext = createContext<{
  showAlert: (message: string, title?: string) => Promise<void>;
  showConfirm: (message: string, title?: string) => Promise<boolean>;
} | null>(null);

export function ModalProvider({ children }: { children: React.ReactNode }) {
  const [modal, setModal] = useState<ModalState | null>(null);
  const pendingRef = useRef<ModalState | null>(null);

  const showAlert = useCallback((message: string, title?: string) => {
    return new Promise<void>((resolve) => {
      const m: ModalState = { title: title || '提示', message, type: 'alert', resolve: () => resolve() };
      pendingRef.current = m;
      setModal(m);
    });
  }, []);

  const showConfirm = useCallback((message: string, title?: string) => {
    return new Promise<boolean>((resolve) => {
      const m: ModalState = { title: title || '确认', message, type: 'confirm', resolve };
      pendingRef.current = m;
      setModal(m);
    });
  }, []);

  const close = (result: boolean) => {
    const m = pendingRef.current || modal;
    if (m) {
      m.resolve(result);
      pendingRef.current = null;
    }
    setModal(null);
  };

  return (
    <ModalContext.Provider value={{ showAlert, showConfirm }}>
      {children}
      {modal && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && close(false)}>
          <div className="modal-container">
            <div className="modal-content">
              <div className="modal-title">{modal.title}</div>
              <div className="modal-icon">{modal.type === 'confirm' ? '❓' : 'ℹ️'}</div>
              <div className="modal-message">{modal.message}</div>
              <div className="modal-actions">
                {modal.type === 'confirm' && (
                  <button className="secondary" onClick={() => close(false)}>
                    取消
                  </button>
                )}
                <button className="primary" onClick={() => close(true)}>
                  确定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalContext.Provider>
  );
}

export function useModal() {
  const ctx = useContext(ModalContext);
  if (!ctx) throw new Error('useModal must be used within ModalProvider');
  return ctx;
}
