import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { SitePage } from './SiteChrome';
import { art } from './files';

/* /token: a static placeholder. No live data, no price, no chart. No token details were given, so none are shown. */

export default function TokenPage() {
  return (
    <SitePage className="s-token">
      <section className="t-wrap" aria-labelledby="t-h">
        <div className="wrap">
          <div className="t-card">
            <img src={art('hero-keyhole.svg')} alt="" decoding="async" />
            <span className="t-badge">
              <Icon name="info" />
              Not a launched token
            </span>
            <h1 id="t-h">Token details to be announced.</h1>
            <p className="s-lead">
              Cubra has not launched a token. There is no token address, sale, airdrop or price yet. If anything is announced, it will be on this page first.
            </p>
            <div className="t-cols">
              <div>
                <h2>What stays true</h2>
                <ul>
                  <li>You don’t need a token to use Cubra. Markets use cUSDC, an encrypted USDC.</li>
                  <li>Who can decrypt what is set by the contracts and Zama’s ACL, not by holding anything.</li>
                </ul>
              </div>
              <div>
                <h2>What a token won’t do</h2>
                <ul>
                  <li>Open anyone’s stake, balance, side or payout. Those stay sealed.</li>
                  <li>Reveal a pool size. Pools are never revealed, not even after the result.</li>
                </ul>
              </div>
            </div>
            <div className="s-cta">
              <Link to="/markets" className="s-btn s-btn-frost">
                Back to app
              </Link>
              <Link to="/" className="s-btn s-btn-ghost">
                Home
              </Link>
            </div>
            <p className="t-fine">Nothing on this page is financial advice or an offer of any token. Treat any token that claims to be Cubra’s with care until it is announced here.</p>
          </div>
        </div>
      </section>
    </SitePage>
  );
}
