/** "Who can see what" for a market. Every row comes from docs/CONFIDENTIALITY.md (via lib/privacy.ts). */
import { Link } from 'react-router-dom';
import { PHASE2 } from '../config/phase';
import { SealedTag, WhoTag } from './Sealed';

export function WhoRows({ hide }: { hide: boolean }) {
  return (
    <div className="wcs">
      <div className="r">
        Your stake
        <SealedTag>Only you</SealedTag>
      </div>
      <div className="r">
        The odds
        <WhoTag all>Everyone</WhoTag>
      </div>
      <div className="r">
        Your side
        {hide ? <SealedTag>Only you</SealedTag> : <WhoTag all>Everyone</WhoTag>}
      </div>
      <div className="r">
        Each batch’s totals, with noise
        <WhoTag all>Everyone</WhoTag>
      </div>
      <div className="r">
        Your payout
        <SealedTag>Only you</SealedTag>
      </div>
      {PHASE2 ? (
        <>
          <div className="r">
            That your profile bet here, by its name
            <WhoTag all>Everyone</WhoTag>
          </div>
          <div className="r">
            Which wallet is behind your profile
            <SealedTag>Only you, on this device</SealedTag>
          </div>
        </>
      ) : (
        <div className="r">
          That your wallet bet here
          <WhoTag all>Everyone</WhoTag>
        </div>
      )}
    </div>
  );
}

export function WhoCanSeePanel({ hide, open, onToggle }: { hide: boolean; open: boolean; onToggle: (o: boolean) => void }) {
  return (
    <details className="panel acc" id="wcs" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <div>
          <h2 className="t-h">Who can see what</h2>
          <small>
            {PHASE2
              ? 'Only you can see your stake, side and payout, and which wallet your profile belongs to. The odds are public.'
              : 'Only you can see your stake, side and payout, unless you unveil them. The odds are public.'}
          </small>
        </div>
        <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="panel-b" style={{ paddingTop: 4, paddingBottom: 4 }}>
        <WhoRows hide={hide} />
      </div>
      <div className="wcs-note">
        <span>The Cubra team, the oracle and the keeper can’t decrypt your stake, side or payout. Only the noisy total of each batch is opened, to move the odds.</span>
        <Link className="link" to="/verify">
          Check it on-chain
        </Link>
      </div>
    </details>
  );
}
