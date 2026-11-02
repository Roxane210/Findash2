import React from 'react';

interface DataTableProps {
  data: any[];
  className?: string;
}

export function DataTable({ data, className }: DataTableProps) {
  if (!data || data.length === 0) {
    return <div className="p-4 text-zinc-400 text-center">Aucune donnée disponible</div>;
  }

  const columns = Object.keys(data[0]).filter(key => key !== '');

  return (
    <div className={`overflow-x-auto rounded-md border border-white/10 ${className || ''}`}>
      <table className="w-full text-sm text-left text-zinc-300">
        <thead className="text-xs uppercase bg-zinc-800/50 text-zinc-400 border-b border-white/10">
          <tr>
            {columns.map((col) => (
              <th key={col} scope="col" className="px-6 py-3 font-medium whitespace-nowrap">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => (
            <tr key={i} className="border-b border-white/5 hover:bg-zinc-800/30 transition-colors">
              {columns.map((col) => {
                let cellValue = row[col];
                // Format numbers if needed
                if (typeof cellValue === 'number') {
                  // If it looks like a percentage or currency, format it
                  if (col.toLowerCase().includes('perf') || col.toLowerCase().includes('%')) {
                    cellValue = `${(cellValue * 100).toFixed(2)}%`;
                  } else if (
                    col.toLowerCase().includes('valeur') || 
                    col.toLowerCase().includes('montant') || 
                    col.toLowerCase().includes('prix') ||
                    col.toLowerCase().includes('gain') ||
                    col.toLowerCase().includes('plus-value') ||
                    col.toLowerCase().includes('performance') ||
                    col.toLowerCase().includes('dividendes')
                  ) {
                    cellValue = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cellValue);
                  } else {
                    cellValue = new Intl.NumberFormat('fr-FR').format(cellValue);
                  }
                }
                
                return (
                  <td key={`${i}-${col}`} className="px-6 py-4 whitespace-nowrap">
                    {cellValue !== null && cellValue !== undefined ? String(cellValue) : '-'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
