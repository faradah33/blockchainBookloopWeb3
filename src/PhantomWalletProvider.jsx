import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelSellerWalletChange,
  getSellerWalletSession,
  revokeSellerWalletSession,
} from './services/phantomAuth.js';
import { PhantomWalletContext } from './phantomWalletContext.js';

function getPhantomProvider() {
  if (typeof window === 'undefined') return null;
  const namespacedProvider = window.phantom?.solana;
  if (namespacedProvider?.isPhantom) return namespacedProvider;
  const legacyProvider = window.solana;
  return legacyProvider?.isPhantom ? legacyProvider : null;
}

function publicKeyToAddress(publicKey) {
  return publicKey?.toString?.() || '';
}

function detectNetwork(provider) {
  const knownNetworks = new Set(['mainnet', 'mainnet-beta', 'devnet', 'testnet']);
  if (typeof provider.network === 'string' && knownNetworks.has(provider.network)) {
    return provider.network;
  }

  const endpoint = provider.connection?.rpcEndpoint || provider.connection?._rpcEndpoint;
  if (typeof endpoint !== 'string') return '';

  try {
    const url = new URL(endpoint);
    const cluster = url.searchParams.get('cluster');
    if (cluster && knownNetworks.has(cluster)) return cluster;
    if (url.hostname === 'api.devnet.solana.com') return 'devnet';
    if (url.hostname === 'api.testnet.solana.com') return 'testnet';
    if (url.hostname === 'api.mainnet-beta.solana.com') return 'mainnet-beta';
  } catch {
    return '';
  }

  return '';
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary);
}

function connectionError(error, fallback) {
  if (error?.code === 4001) return 'Koneksi Phantom dibatalkan.';
  if (error?.code === -32002) return 'Phantom sedang memproses permintaan lain. Buka ekstensi lalu coba lagi.';
  return error?.message || fallback;
}

export function PhantomWalletProvider({ children }) {
  const operationRef = useRef(0);
  const sessionRequestRef = useRef(0);
  const walletChangePendingRef = useRef(false);
  const sessionRef = useRef(null);
  const [wallet, setWallet] = useState({
    address: '',
    network: '',
    status: 'disconnected',
    error: '',
    changingAccount: false,
  });
  const [session, setSession] = useState({
    status: 'checking',
    user: null,
    error: '',
  });

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const revokeForWalletChange = useCallback(async () => {
    if (walletChangePendingRef.current) return;
    sessionRequestRef.current += 1;
    setSession({ status: 'revoking', user: null, error: '' });
    try {
      await revokeSellerWalletSession();
      setSession({ status: 'unauthenticated', user: null, error: '' });
    } catch (error) {
      console.error('Sesi backend tidak dapat dicabut setelah perubahan wallet.', error);
      setSession({
        status: 'error',
        user: null,
        error: 'Sesi wallet tidak dapat dicabut. Periksa koneksi lalu coba logout kembali.',
      });
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const requestId = ++sessionRequestRef.current;
    try {
      const user = await getSellerWalletSession();
      if (requestId !== sessionRequestRef.current) return null;
      if (
        user.role !== 'seller'
        || !user.email
        || !user.shopId
        || !user.walletAddress
        || !user.expiresAt
      ) {
        throw new Error('Backend mengembalikan sesi wallet yang tidak valid.');
      }

      const provider = getPhantomProvider();
      const connectedAddress = provider?.isConnected
        ? publicKeyToAddress(provider.publicKey)
        : '';
      if (connectedAddress && connectedAddress !== user.walletAddress) {
        await revokeSellerWalletSession();
        if (requestId !== sessionRequestRef.current) return null;
        setSession({ status: 'unauthenticated', user: null, error: '' });
        return null;
      }

      if (connectedAddress) {
        setWallet({
          address: connectedAddress,
          network: detectNetwork(provider),
          status: 'connected',
          error: '',
          changingAccount: false,
        });
      }
      setSession({ status: 'authenticated', user, error: '' });
      return user;
    } catch (error) {
      if (requestId !== sessionRequestRef.current) return null;
      if (error.status === 401) {
        setSession({ status: 'unauthenticated', user: null, error: '' });
        return null;
      }
      setSession({
        status: 'error',
        user: null,
        error: error.message || 'Status sesi wallet tidak dapat diperiksa.',
      });
      throw error;
    }
  }, []);

  const logoutSession = useCallback(async () => {
    sessionRequestRef.current += 1;
    setSession({ status: 'revoking', user: null, error: '' });
    try {
      await revokeSellerWalletSession();
      setSession({ status: 'unauthenticated', user: null, error: '' });
    } catch (error) {
      setSession({
        status: 'error',
        user: null,
        error: 'Logout backend gagal. Periksa koneksi dan coba lagi.',
      });
      throw error;
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      refreshSession().catch((error) => {
        console.error('Pemeriksaan sesi wallet gagal.', error);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshSession]);

  useEffect(() => {
    if (session.status !== 'authenticated' || !session.user?.expiresAt) return undefined;
    let active = true;
    const expiresAt = Date.parse(session.user.expiresAt);
    const check = () => {
      if (active) refreshSession().catch((error) => {
        console.error('Pemeriksaan sesi wallet gagal.', error);
      });
    };
    const interval = window.setInterval(check, 60 * 1000);
    const expiry = Number.isFinite(expiresAt)
      ? window.setTimeout(check, Math.max(0, expiresAt - Date.now()))
      : null;
    return () => {
      active = false;
      window.clearInterval(interval);
      if (expiry) window.clearTimeout(expiry);
    };
  }, [refreshSession, session.status, session.user?.expiresAt]);

  useEffect(() => {
    let attachedProvider = null;
    let removeProviderListeners = () => {};

    function registerProviderListeners() {
      const provider = getPhantomProvider();
      if (!provider || provider === attachedProvider) return;
      removeProviderListeners();
      attachedProvider = provider;

      function setConnected(publicKey) {
        const address = publicKeyToAddress(publicKey || provider.publicKey);
        if (address) {
          setWallet({
            address,
            network: detectNetwork(provider),
            status: 'connected',
            error: '',
            changingAccount: walletChangePendingRef.current,
          });
        } else {
          setWallet({
            address: '',
            network: '',
            status: 'disconnected',
            error: '',
            changingAccount: walletChangePendingRef.current,
          });
        }
      }

      function handleConnect(publicKey) {
        setConnected(publicKey);
      }

      function handleDisconnect() {
        setWallet({
          address: '',
          network: '',
          status: 'disconnected',
          error: '',
          changingAccount: walletChangePendingRef.current,
        });
        if (
          sessionRef.current?.status === 'authenticated'
          && !walletChangePendingRef.current
        ) {
          revokeForWalletChange();
        }
      }

      function handleAccountChanged(publicKey) {
        if (publicKey === null) {
          handleDisconnect();
          return;
        }
        const address = publicKeyToAddress(publicKey);
        setConnected(publicKey);
        if (
          address
          && sessionRef.current?.status === 'authenticated'
          && address !== sessionRef.current.user?.walletAddress
          && !walletChangePendingRef.current
        ) {
          revokeForWalletChange();
        }
      }

      provider.on('connect', handleConnect);
      provider.on('disconnect', handleDisconnect);
      provider.on('accountChanged', handleAccountChanged);
      removeProviderListeners = () => {
        provider.removeListener('connect', handleConnect);
        provider.removeListener('disconnect', handleDisconnect);
        provider.removeListener('accountChanged', handleAccountChanged);
      };
    }

    registerProviderListeners();
    window.addEventListener('load', registerProviderListeners, { once: true });
    return () => {
      window.removeEventListener('load', registerProviderListeners);
      removeProviderListeners();
    };
  }, [revokeForWalletChange]);

  const connect = useCallback(async () => {
    const operation = ++operationRef.current;
    const provider = getPhantomProvider();
    if (!provider) {
      const error = 'Phantom belum ditemukan. Pasang atau buka ekstensi Phantom untuk melanjutkan.';
      setWallet({
        address: '',
        network: '',
        status: 'disconnected',
        error,
        changingAccount: false,
      });
      return { ok: false, error };
    }

    setWallet((current) => ({ ...current, status: 'connecting', error: '' }));
    try {
      const response = await provider.connect();
      const address = publicKeyToAddress(response?.publicKey || provider.publicKey);
      if (!provider.isConnected || !address) {
        throw new Error('Phantom belum mengonfirmasi koneksi wallet.');
      }
      const network = detectNetwork(provider);
      if (operationRef.current === operation) {
        setWallet({ address, network, status: 'connected', error: '', changingAccount: false });
      }
      return { ok: true, address, network };
    } catch (error) {
      const message = connectionError(error, 'Koneksi Phantom gagal. Silakan coba lagi.');
      if (operationRef.current === operation) {
        setWallet({
          address: '',
          network: '',
          status: 'disconnected',
          error: message,
          changingAccount: false,
        });
      }
      return { ok: false, error: message };
    }
  }, []);

  const signMessage = useCallback(async (message) => {
    const operation = ++operationRef.current;
    const provider = getPhantomProvider();
    if (!provider) {
      const error = 'Phantom belum ditemukan. Pasang atau buka ekstensi Phantom untuk melanjutkan.';
      setWallet((current) => ({ ...current, error }));
      return { ok: false, error };
    }
    if (!provider.isConnected || !provider.publicKey) {
      const error = 'Wallet Phantom tidak tersedia. Hubungkan kembali wallet lalu coba lagi.';
      setWallet((current) => ({ ...current, error }));
      return { ok: false, error };
    }
    if (typeof provider.signMessage !== 'function') {
      const error = 'Phantom tidak mendukung tanda tangan pesan pada versi ini.';
      setWallet((current) => ({ ...current, error }));
      return { ok: false, error };
    }

    try {
      const response = await provider.signMessage(new TextEncoder().encode(message), 'utf8');
      const signature = response?.signature;
      const address = publicKeyToAddress(response?.publicKey || provider.publicKey);
      if (!(signature instanceof Uint8Array) || signature.length !== 64 || !address) {
        throw new Error('Verifikasi wallet gagal.');
      }
      const network = detectNetwork(provider);
      if (operationRef.current === operation) {
        setWallet({
          address,
          network,
          status: 'connected',
          error: '',
          changingAccount: walletChangePendingRef.current,
        });
      }
      return {
        ok: true,
        signature: bytesToBase64(signature),
        publicKey: address,
      };
    } catch (error) {
      const message = error?.code === 4001
        ? 'Tanda tangan login Phantom ditolak.'
        : connectionError(error, 'Verifikasi wallet gagal.');
      if (operationRef.current === operation) {
        setWallet((current) => ({ ...current, error: message }));
      }
      return { ok: false, error: message };
    }
  }, []);

  const signAndSendTransaction = useCallback(async (transaction) => {
    const provider = getPhantomProvider();
    if (!provider) {
      return { ok: false, error: 'Phantom belum ditemukan. Pasang atau buka ekstensi Phantom.' };
    }
    if (!provider.isConnected || !provider.publicKey) {
      return { ok: false, error: 'Wallet Phantom belum terhubung.' };
    }
    if (typeof provider.signAndSendTransaction !== 'function') {
      return { ok: false, error: 'Versi Phantom tidak mendukung signAndSendTransaction.' };
    }
    try {
      const response = await provider.signAndSendTransaction(transaction);
      const signature = typeof response === 'string'
        ? response
        : response?.signature || '';
      if (!signature) throw new Error('Phantom tidak mengembalikan signature transaksi.');
      return { ok: true, signature };
    } catch (error) {
      if (error?.code === 4001) {
        return { ok: false, cancelled: true, error: 'Konfirmasi transaksi dibatalkan di Phantom.' };
      }
      return {
        ok: false,
        error: connectionError(error, 'Transaksi Phantom gagal dikirim.'),
      };
    }
  }, []);

  const selectDifferentWallet = useCallback(async () => {
    const provider = getPhantomProvider();
    const previousAddress = wallet.address;
    if (!provider || !previousAddress) {
      return { ok: false, error: 'Wallet Phantom saat ini tidak tersedia.' };
    }

    walletChangePendingRef.current = true;
    setWallet((current) => ({ ...current, status: 'connecting', error: '', changingAccount: true }));
    try {
      if (provider.isConnected) await provider.disconnect();
      const response = await provider.connect();
      const address = publicKeyToAddress(response?.publicKey || provider.publicKey);
      if (!provider.isConnected || !address) {
        throw new Error('Phantom belum mengonfirmasi koneksi wallet baru.');
      }
      if (address === previousAddress) {
        throw new Error('Pilih wallet Phantom yang berbeda dari akun saat ini.');
      }
      setWallet({
        address,
        network: detectNetwork(provider),
        status: 'connected',
        error: '',
        changingAccount: true,
      });
      return { ok: true, address };
    } catch (error) {
      const message = connectionError(error, 'Tidak dapat memilih wallet baru.');
      walletChangePendingRef.current = false;
      const address = provider.isConnected ? publicKeyToAddress(provider.publicKey) : '';
      setWallet({
        address,
        network: address ? detectNetwork(provider) : '',
        status: address ? 'connected' : 'disconnected',
        error: message,
        changingAccount: false,
      });
      const activeSession = sessionRef.current;
      if (
        activeSession?.status === 'authenticated'
        && (!address || address !== activeSession.user?.walletAddress)
      ) {
        revokeForWalletChange();
      }
      return { ok: false, error: message };
    }
  }, [revokeForWalletChange, wallet.address]);

  const finishWalletChange = useCallback(() => {
    sessionRequestRef.current += 1;
    walletChangePendingRef.current = false;
    setWallet((current) => ({ ...current, changingAccount: false }));
    setSession({ status: 'unauthenticated', user: null, error: '' });
  }, []);

  const cancelWalletChange = useCallback(async () => {
    let cancelError = '';
    try {
      await cancelSellerWalletChange();
    } catch (error) {
      cancelError = error.message || 'Proses penggantian wallet gagal dibatalkan.';
    }

    walletChangePendingRef.current = false;
    const provider = getPhantomProvider();
    const address = provider?.isConnected ? publicKeyToAddress(provider.publicKey) : '';
    setWallet({
      address,
      network: address ? detectNetwork(provider) : '',
      status: address ? 'connected' : 'disconnected',
      error: cancelError,
      changingAccount: false,
    });
    const activeSession = sessionRef.current;
    if (
      activeSession?.status === 'authenticated'
      && (!address || address !== activeSession.user?.walletAddress)
    ) {
      await revokeForWalletChange();
    }
    if (cancelError) throw new Error(cancelError);
  }, [revokeForWalletChange]);

  const value = useMemo(() => ({
    wallet,
    session,
    connect,
    signMessage,
    signAndSendTransaction,
    refreshSession,
    logoutSession,
    selectDifferentWallet,
    finishWalletChange,
    cancelWalletChange,
  }), [
    wallet,
    session,
    connect,
    signMessage,
    signAndSendTransaction,
    refreshSession,
    logoutSession,
    selectDifferentWallet,
    finishWalletChange,
    cancelWalletChange,
  ]);

  return (
    <PhantomWalletContext.Provider value={value}>
      {children}
    </PhantomWalletContext.Provider>
  );
}
