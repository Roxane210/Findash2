import React from 'react';
import PortfolioPage from '../components/PortfolioPage';

export default function PEAPME() {
  return (
    <PortfolioPage
      title="Portefeuille PEA PME"
      subtitle="Plan d'Épargne en Actions PME / ETI françaises et européennes éligibles"
      badgeLabel="Source: Travail_CTO_PEAPME"
      badgeColor="purple"
      compteFilter="PEA PME"
      csvFileName="PEA_PME_Positions"
      cashPocketKey="PEA_PME"
    />
  );
}
