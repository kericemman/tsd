import type { ActivityDay } from "@/modules/newsroom/dashboard";

function points(values: number[], top: number): string {
  return values.map((value, index) => `${48 + index * 46},${180 - (value / top) * 142}`).join(" ");
}

export function NewsroomActivityChart({ days }: { days: ActivityDay[] }) {
  const max = Math.max(1, ...days.flatMap((day) => [day.leads, day.published]));
  const ceiling = Math.max(2, Math.ceil(max / 2) * 2);
  const leadPoints = points(
    days.map((day) => day.leads),
    ceiling,
  );
  const publishedPoints = points(
    days.map((day) => day.published),
    ceiling,
  );
  const leadTotal = days.reduce((sum, day) => sum + day.leads, 0);
  const publishedTotal = days.reduce((sum, day) => sum + day.published, 0);
  return (
    <section className="studio-chart-panel" aria-labelledby="activity-heading">
      <div className="studio-chart-head">
        <div>
          <h2 id="activity-heading">Last 14 days</h2>
          <p>Topics found and stories published each day.</p>
        </div>
        <div className="studio-chart-totals" aria-label="Activity totals">
          <span>
            <i className="studio-dot studio-dot-leads" /> {leadTotal} topics found
          </span>
          <span>
            <i className="studio-dot studio-dot-published" /> {publishedTotal} published
          </span>
        </div>
      </div>
      <div className="studio-chart-scroll">
        <svg
          viewBox="0 0 690 225"
          role="img"
          aria-label={`Last 14 days: ${leadTotal} topics found and ${publishedTotal} stories published`}
        >
          {[0, 0.5, 1].map((step) => {
            const y = 180 - step * 142;
            return (
              <g key={step}>
                <line x1="48" x2="646" y1={y} y2={y} className="studio-chart-grid" />
                <text x="8" y={y + 4} className="studio-chart-label">
                  {Math.round(step * ceiling)}
                </text>
              </g>
            );
          })}
          <polyline points={leadPoints} className="studio-chart-line studio-chart-line-leads" />
          <polyline
            points={publishedPoints}
            className="studio-chart-line studio-chart-line-published"
          />
          {[0, 3, 6, 9, 13].map((index) => (
            <text
              key={index}
              x={48 + index * 46}
              y="213"
              textAnchor="middle"
              className="studio-chart-label"
            >
              {new Date(`${days[index].date}T12:00:00+03:00`).toLocaleDateString("en-KE", {
                day: "numeric",
                month: "short",
                timeZone: "Africa/Nairobi",
              })}
            </text>
          ))}
        </svg>
      </div>
    </section>
  );
}
