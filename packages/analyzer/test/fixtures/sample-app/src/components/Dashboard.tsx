import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';

import { Toolbar } from './Toolbar';

const ThemeContext = createContext('light');

interface DashboardProps extends PropsWithChildren {
  title: string;
}

export function Dashboard({ children, title }: DashboardProps) {
  const [count, setCount] = useState(0);
  const theme = useContext(ThemeContext);
  const titleLabel = useMemo(() => `${title}-${theme}-${count}`, [title, theme, count]);

  useEffect(() => {
    setCount((value) => value + 1);
  }, [titleLabel]);

  return (
    <section>
      <Toolbar />
      <h1>{titleLabel}</h1>
      {children}
    </section>
  );
}
