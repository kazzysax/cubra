import { Link } from 'react-router-dom';
import mark from '../assets/cubra-mark-small.svg';
import wordmark from '../assets/cubra-wordmark.svg';

export function Brand() {
  return (
    <Link to="/markets" className="brand" aria-label="Cubra, all markets">
      <img className="mk" src={mark} alt="" width={30} height={30} />
      <img className="wm" src={wordmark} alt="" height={15} />
    </Link>
  );
}
