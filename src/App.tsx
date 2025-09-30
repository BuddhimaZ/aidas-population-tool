import { Route, Routes, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import ProvidersPage from './pages/ProvidersPage'
import ModelsPage from './pages/ModelsPage'
import VoicesPage from './pages/VoicesPage'
import BulkModelsPage from './pages/BulkModelsPage'
import BulkVoicesPage from './pages/BulkVoicesPage'
import './components/layout.css'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>        
        <Route index element={<Navigate to="/providers" replace />} />
        <Route path="providers" element={<ProvidersPage />} />
        <Route path="models" element={<ModelsPage />} />
        <Route path="voices" element={<VoicesPage />} />
        <Route path="bulk">
          <Route path="models" element={<BulkModelsPage />} />
          <Route path="voices" element={<BulkVoicesPage />} />
        </Route>
        <Route path="*" element={<div className="page"><h2>Not Found</h2></div>} />
      </Route>
    </Routes>
  )
}
