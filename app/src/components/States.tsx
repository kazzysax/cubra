import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import mark from '../assets/cubra-mark-glow-transparent.svg';
import { EclProg } from './Steps';

export function PageLoading() {
  return (
    <div className="wrap page-loading" role="status" aria-label="Loading">
      <EclProg />
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <img src={mark} alt="" width={72} height={72} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = (error as { shortMessage?: string; message?: string })?.shortMessage ?? (error as Error)?.message ?? String(error);
  return (
    <div className="banner err-banner" role="alert">
      <span className="grow">Could not read from the chain. {msg.split('\n')[0].slice(0, 160)}</span>
      {retry && (
        <button type="button" className="btn btn-ghost sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function NotDeployed() {
  return (
    <div className="banner" role="status">
      <span className="grow">
        Cubra’s contracts have no address for this network yet. Run the local stack, or switch to demo data with <code className="mono">npm run dev:demo</code>.
      </span>
      <Link className="btn btn-ghost sm" to="/verify">
        Details
      </Link>
    </div>
  );
}
