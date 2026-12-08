import React from 'react';
import PortfolioPage from '../components/PortfolioPage';

export default function CTO() {
  return (
    <PortfolioPage
      title="Portefeuille CTO"
      subtitle="Compte-Titres Ordinaire (ETFs mondiaux, obligations & titres internationaux)"
      badgeLabel="Source: Travail_CTO_PEAPME"
      badgeColor="sky"
      compteFilter="Ordinaire"
      csvFileName="CTO_Positions"
      cashPocketKey="CTO"
    />
  );
}
