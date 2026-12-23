import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState } from '../components/ui.jsx';

export default function NotFoundPage() {
  return (
    <EmptyState icon={Compass} title="Page not found" action={<Link to="/" className="btn btn--primary">Go to my dashboard</Link>}>
      The page you were looking for does not exist or has moved.
    </EmptyState>
  );
}
