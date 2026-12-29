/** School bar at the top of a page. public/logo.png is the logo file from the school website, unaltered. */
export function Brand({ slim = false, who }: { slim?: boolean; who?: string }) {
  return (
    <div className={`brand ${slim ? 'slim' : ''}`}>
      <img src="./logo.png" alt="Meridian" />
      <span>Pitching Lab</span>
      {who && <span className="brand-who">{who}</span>}
    </div>
  );
}
