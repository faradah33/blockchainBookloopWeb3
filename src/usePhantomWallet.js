import { useContext } from 'react';
import { PhantomWalletContext } from './phantomWalletContext.js';

export function usePhantomWallet() {
  const context = useContext(PhantomWalletContext);
  if (!context) {
    throw new Error('usePhantomWallet harus digunakan di dalam PhantomWalletProvider.');
  }
  return context;
}
