import { NavLink, Outlet } from 'react-router-dom'
import './layout.css'

export function Layout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <h1 className="logo">Population Admin</h1>
        <nav>
          <ul>
            <li><NavLink to="/providers">Providers</NavLink></li>
            <li><NavLink to="/models">Models</NavLink></li>
            <li><NavLink to="/voices">Voices</NavLink></li>
            <li className="sep" />
            <li><NavLink to="/bulk/models">Bulk Models</NavLink></li>
            <li><NavLink to="/bulk/voices">Bulk Voices</NavLink></li>
          </ul>
        </nav>
      </aside>
      <main className="main"><Outlet /></main>
    </div>
  )
}

export default Layout
