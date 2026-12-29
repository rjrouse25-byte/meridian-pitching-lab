/** School bar at the top of a page. The mark is public/mark.svg, so swapping that one file changes it everywhere. */
export function Brand() {
  return (
    <div className="brand">
      <img src="./mark.svg" alt="" />
      <span>Meridian Pitching</span>
    </div>
  );
}
