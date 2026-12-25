import { Link } from 'react-router-dom';
import { Empty } from '../components/States';

export default function NotFoundPage() {
  return (
    <div className="wrap pb">
      <Empty
        title="This page doesn’t exist"
        action={
          <Link className="btn btn-ghost" to="/markets">
            Browse markets
          </Link>
        }
      >
        Check the link, or start from the markets.
      </Empty>
    </div>
  );
}
