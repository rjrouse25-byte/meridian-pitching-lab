/** School bar at the top of a page. public/logo.png is the logo file from the school website, unaltered. */
export function Brand() {
  return (
    <div className="brand">
      <img src="./logo.png" alt="" />
      <span>Meridian Pitching</span>
    </div>
  );
}
