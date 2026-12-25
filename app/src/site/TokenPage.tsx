import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { SitePage } from './SiteChrome';
import { art } from './files';

/* /token: a static placeholder. No live data, no price, no chart. No token details were given, so none are shown. */

export default function TokenPage() {
  return (
    <SitePage className="s-token">
      <section className="t-wrap" aria-labelledby="t-h">
        <div className="t-art" aria-hidden="true">
          <img src={art('coin-sealed.webp')} alt="" width={900} height={1032} decoding="async" />
        </div>
        <div className="wrap">
          <div className="t-in">
            <span className="t-badge">
              <Icon name="info" />
              Not a launched token
            </span>
            <h1 id="t-h">
              Token details <span className="dim">to be announced.</span>
            </h1>
            <p className="s-lead">
              Cubra has not launched a token. There is no token address, sale, airdrop or price yet.
            </p>
            <div className="s-cta">
              <Link to="/markets" className="s-btn s-btn-frost">
                Open markets
              </Link>
              <Link to="/" className="s-btn s-btn-ghost">
                Home
              </Link>
            </div>
            <div className="t-cols">
              <div>
                <h2>What is true today</h2>
                <ul>
                  <li>You don’t need a token to use Cubra. Markets use cUSDC, an encrypted USDC.</li>
                  <li>Who can decrypt what is set by the contracts and Zama’s ACL, not by holding anything.</li>
                </ul>
              </div>
            </div>
            <p className="t-fine">Nothing on this page is financial advice or an offer of any token. Be wary of any token that claims to be Cubra’s.</p>
          </div>
        </div>
      </section>
    </SitePage>
  );
}
