import { summarizePatrimoineRows } from '../../src/services/patrimoineParser';
import { toRowArray, type GeminiPortfolioInput, type PortfolioRow } from './geminiRuntime';

function mapTravailCtoPeaPmeRows(rows: PortfolioRow[], compte: string) {
  return rows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row["Nombre d'actions"] ?? row['Nombre Actions'] ?? 0);
      return shares > 0;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['Nom'] || row['Entreprise'] || row['Société'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row["Nombre d'actions"] ?? row['Nombre Actions'] ?? 0);
      const cours = Number(row['cours'] ?? row['Cours action jour'] ?? row['Prx Individuel'] ?? 0);
      const valeur = Number(row['valeur'] ?? row['Valeur Totale du jour'] ?? row['Valeur Totale'] ?? (actions * cours) ?? 0);
      const coutAchat = Number(row['coutAchat'] ?? row['cout_achat'] ?? row['SUM de Total cost of Transaction'] ?? row['Prix Achat'] ?? 0);
      const pru = Number(row['pru'] ?? (actions > 0 && coutAchat > 0 ? coutAchat / actions : cours) ?? 0);
      const pvMv = Number(row['pvMv'] ?? row['pv_mv_latente'] ?? (valeur - coutAchat) ?? 0);
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? (coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0));
      const dividendes = Number(row['dividendes'] ?? row['Dividendes Totaux'] ?? row['Somme de Dividendes'] ?? 0);

      return {
        nom,
        ticker,
        compte,
        actions: Math.round(actions * 1000) / 1000,
        cours: Math.round(cours * 100) / 100,
        pru: Math.round(pru * 100) / 100,
        valeur: Math.round(valeur * 100) / 100,
        cout_achat: Math.round(coutAchat * 100) / 100,
        pv_mv_latente: Math.round(pvMv * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(dividendes * 100) / 100,
      };
    });
}

/**
 * Filter, normalize, and compact portfolio payload across all accounts
 * (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding, Patrimoine)
 * to provide exhaustive, granular position visibility to Gemini.
 */
export function compactPortfolioData(portfolioData: GeminiPortfolioInput) {
  const patrimoineRows = toRowArray(portfolioData.patrimoine);
  const peaRows = toRowArray(portfolioData.pea);
  const peaFranceRows = toRowArray(portfolioData.peaFrance ?? portfolioData.pea_france);
  const ctoRows = toRowArray(portfolioData.cto);
  const peaPmeRows = toRowArray(portfolioData.peaPme);
  const peaPmeSnakeRows = toRowArray(portfolioData.pea_pme);
  const revolutRows = toRowArray(portfolioData.revolut);
  const revolutSnakeRows = toRowArray(portfolioData.revolut_actions);
  const travailCtoPeaPmeRows = toRowArray(portfolioData.travail_cto_peapme);
  const cryptoRows = toRowArray(portfolioData.crypto);
  const crowdfundingRows = toRowArray(portfolioData.crowdfunding);

  // 1. Patrimoine global (avec Type exact, Bloqué/Disponible et synthèse liquidité)
  const patrimoineSummary = summarizePatrimoineRows(patrimoineRows);
  const cleanPatrimoine = patrimoineSummary.items.map((item) => ({
    nom: item.name,
    type: item.typeRaw,
    categorie: item.categoryKey,
    valeur: item.value,
    bloque: item.isBlocked,
    disponibilite: item.isBlocked ? 'Bloqué' : 'Disponible',
    part_pct:
      !item.isDebt && patrimoineSummary.grossAssets > 0
        ? Math.round((item.absValue / patrimoineSummary.grossAssets) * 1000) / 10
        : 0,
  }));

  const patrimoineLiquidite = {
    actifs_bruts_eur: patrimoineSummary.grossAssets,
    dettes_eur: patrimoineSummary.totalDebts,
    patrimoine_net_eur: patrimoineSummary.netWorth,
    disponible_eur: patrimoineSummary.availableTotal,
    bloque_eur: patrimoineSummary.blockedTotal,
    part_disponible_pct: patrimoineSummary.availableRatioPct,
    part_bloquee_pct: patrimoineSummary.blockedRatioPct,
    repartition_par_type: patrimoineSummary.typeBreakdown,
  };


  // 2. PEA (Plan d'Épargne en Actions)
  const cleanPEA = peaRows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row['Nombre Actions'] ?? row['Quantité'] ?? 0);
      return shares > 0;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['entreprise'] || row['Nom Entreprise'] || row['Entreprise'] || row['Nom'] || row['Société'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row['Nombre Actions'] ?? 0);
      const cours = Number(row['cours'] ?? row['Prx Individuel'] ?? row['Cours Actuel €'] ?? row['Cours action jour'] ?? 0);
      const valeur = Number(row['valeur'] ?? row['Valeur Totale'] ?? row['Valeur Actuelle €'] ?? (actions * cours) ?? 0);
      const coutAchat = Number(row['coutAchat'] ?? row['cout_achat'] ?? row['Prix Achat'] ?? 0);
      const pru = Number(row['pru'] ?? (actions > 0 && coutAchat > 0 ? coutAchat / actions : cours) ?? row['PRU €'] ?? 0);
      const pvMv = Number(row['pvMv'] ?? row['pv_mv_latente'] ?? row['Plus/Moins-Value Latente €'] ?? (valeur - coutAchat) ?? 0);
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? row['Performance %'] ?? (coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0));
      const dividendes = Number(row['dividendes'] ?? row['Somme de Dividendes'] ?? row['Dividendes Annuels Estimés €'] ?? 0);

      return {
        nom,
        ticker,
        actions: Math.round(actions * 1000) / 1000,
        cours: Math.round(cours * 100) / 100,
        pru: Math.round(pru * 100) / 100,
        valeur: Math.round(valeur * 100) / 100,
        cout_achat: Math.round(coutAchat * 100) / 100,
        pv_mv_latente: Math.round(pvMv * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(dividendes * 100) / 100,
      };
    });

  // 3. CTO (Compte-Titres Ordinaire)
  let rawCtoRows = ctoRows;
  if (rawCtoRows.length === 0 && travailCtoPeaPmeRows.length > 0) {
    rawCtoRows = travailCtoPeaPmeRows.filter((r) => {
      const c = String(r['Compte'] || '').toLowerCase();
      return c === 'ordinaire' || c.includes('cto');
    });
  }
  const cleanCTO = mapTravailCtoPeaPmeRows(rawCtoRows, 'CTO (Compte-Titres)');

  // 4. PEA PME
  let rawPmeRows = peaPmeRows.length > 0 ? peaPmeRows : peaPmeSnakeRows;
  if (rawPmeRows.length === 0 && travailCtoPeaPmeRows.length > 0) {
    rawPmeRows = travailCtoPeaPmeRows.filter((r) => {
      const c = String(r['Compte'] || '').toLowerCase();
      return c === 'pea_pme' || c.includes('pme');
    });
  }
  const cleanPEAPME = mapTravailCtoPeaPmeRows(rawPmeRows, 'PEA PME');

  // 5. Revolut Actions & ETFs
  const rawRevolutRows = revolutRows.length > 0 ? revolutRows : revolutSnakeRows;
  const cleanRevolut = rawRevolutRows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row['shares'] ?? row['Quantité'] ?? 0);
      return shares > 0.0001;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['name'] || row['ticker'] || row['Nom'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row['shares'] ?? 0);
      const devise = String(row['devise'] || row['currency'] || 'USD');
      const pruEur = Number(row['pruEur'] ?? row['pru_eur'] ?? 0);
      const coursEur = Number(row['coursEur'] ?? row['currentPriceEur'] ?? row['cours_eur'] ?? pruEur);
      const coutAchatEur = Number(row['coutAchatEur'] ?? row['cout_achat_eur'] ?? row['buyAmountEur'] ?? (actions * pruEur));
      const valeurEur = Number(row['valeurEur'] ?? row['currentValueEur'] ?? row['valeur_eur'] ?? (actions * coursEur) ?? coutAchatEur);
      const pvMvEur = Number(row['pvMvEur'] ?? row['pv_mv_latente_eur'] ?? (valeurEur - coutAchatEur));
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? (coutAchatEur > 0 ? (pvMvEur / coutAchatEur) * 100 : 0));
      const dividendesEur = Number(row['dividendesEur'] ?? row['dividendsEur'] ?? row['dividendes_eur'] ?? 0);
      const secteur = String(row['secteur'] || row['sector'] || 'Action');

      return {
        nom,
        ticker,
        secteur,
        compte: 'Revolut Actions',
        devise,
        actions: Math.round(actions * 1000) / 1000,
        cours_eur: Math.round(coursEur * 100) / 100,
        pru_eur: Math.round(pruEur * 100) / 100,
        valeur_eur: Math.round(valeurEur * 100) / 100,
        cout_achat_eur: Math.round(coutAchatEur * 100) / 100,
        pv_mv_latente_eur: Math.round(pvMvEur * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes_eur: Math.round(dividendesEur * 100) / 100,
      };
    });

  // 6. Crypto
  const cleanCrypto = cryptoRows
    .filter((row) => Object.keys(row).length > 0)
    .map((row) => ({
      crypto: row['crypto'] || row['Actif'] || row['Nom'] || row['Crypto'] || row['Symbole'] || '',
      quantite: Number(row['quantite'] ?? row['Quantité'] ?? 0),
      cours: Number(row['cours'] ?? row['Cours Actuel €'] ?? row['Prix Actuel €'] ?? 0),
      valeur: Number(row['valeur'] ?? row['Valeur Actuelle €'] ?? row['Montant €'] ?? row['Total €'] ?? 0),
      perf_pct: Number(row['perf_pct'] ?? row['Performance %'] ?? row['PV/MV %'] ?? 0),
    }));

  // 7. Crowdfunding (prioritize active investments and overdue projects)
  const rawCf = crowdfundingRows;
  const activeCf = rawCf.filter((r) => {
    const stillInvested = Number(r['valeurEncoreInvestie'] ?? r['Valeur encore investie'] ?? 0);
    return stillInvested > 0 || r['statut'] === 'En cours' || Boolean(r['isOverdue']);
  });

  const sourceCf = activeCf.length > 0 ? activeCf : rawCf.slice(0, 40);

  const cleanCrowdfunding = sourceCf.map((row) => {
    const projet = String(row['projet'] || row['Nom opération crowdfunding immobilier'] || row['Nom Projet'] || row['Projet'] || '').trim();
    const plateforme = String(row['plateforme'] || row['Compte'] || row['Plateforme'] || '').trim();
    const montantInvesti = Number(row['montantInvesti'] ?? row['Investissement initial'] ?? row['Montant Investi €'] ?? row['Montant €'] ?? 0);
    const valeurEncoreInvestie = Number(row['valeurEncoreInvestie'] ?? row['Valeur encore investie'] ?? montantInvesti);
    const tauxPct = Number(row['tauxPct'] ?? row['Pourcentage annuel'] ?? row['Taux Intérêt %'] ?? row['Taux %'] ?? 0);
    const dateFin = String(row['dateFin'] || row['DAte de fin'] || row['Date de Remboursement'] || '').trim();
    const daysOverdue = Number(row['daysOverdue'] ?? 0);
    const statut = String(row['statut'] || (valeurEncoreInvestie > 0 ? 'En cours' : 'Remboursé'));

    return {
      projet,
      plateforme,
      montant_investi: Math.round(montantInvesti * 100) / 100,
      valeur_encore_investie: Math.round(valeurEncoreInvestie * 100) / 100,
      taux_pct: Math.round(tauxPct * 10) / 10,
      date_remboursement: dateFin,
      jours_retard: daysOverdue > 0 ? daysOverdue : 0,
      statut,
    };
  });

  const cleanPeaFrance = mapTravailCtoPeaPmeRows(peaFranceRows, 'PEA France');
  const peaCashPockets =
    portfolioData.peaCashPockets && typeof portfolioData.peaCashPockets === 'object'
      ? portfolioData.peaCashPockets
      : undefined;
  const dataSourceMode =
    typeof portfolioData.dataSourceMode === 'string' ? portfolioData.dataSourceMode : undefined;

  return {
    patrimoine: cleanPatrimoine,
    patrimoine_liquidite: patrimoineLiquidite,
    pea: cleanPEA,
    ...(cleanPeaFrance.length > 0 ? { pea_france: cleanPeaFrance } : {}),
    cto: cleanCTO,
    pea_pme: cleanPEAPME,
    revolut_actions: cleanRevolut,
    crypto: cleanCrypto,
    crowdfunding: cleanCrowdfunding,
    ...(peaCashPockets ? { pea_cash_pockets: peaCashPockets } : {}),
    ...(dataSourceMode ? { data_source_mode: dataSourceMode } : {}),
  };
}
