import { Dashboard } from './components/Dashboard';
import UserCard from './components/UserCard';
import { formatUser } from './lib/format';

export default function App() {
  return (
    <Dashboard title={formatUser('Casey')}>
      <UserCard />
    </Dashboard>
  );
}
