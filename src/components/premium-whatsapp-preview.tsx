export function PremiumWhatsAppPreview() {
  return (
    <div
      className="premium-whatsapp-figure"
      role="img"
      aria-label="Concept preview of a personalized Tech Stories Daily WhatsApp briefing, with a topic match, context and report link"
    >
      <div className="premium-phone" aria-hidden="true">
        <div className="premium-phone-status">
          <span>9:41</span>
          <span>●●● ▰</span>
        </div>
        <div className="premium-phone-app">
          <span>‹</span>
          <span>WhatsApp</span>
          <span>•••</span>
        </div>
        <div className="premium-phone-chat-head">
          <span className="premium-chat-avatar">TD</span>
          <div>
            <strong>Tech Stories Daily</strong>
            <small>Premium briefing</small>
          </div>
        </div>
        <div className="premium-phone-chat">
          <div className="premium-chat-date">Today</div>
          <div className="premium-chat-bubble">
            <span className="premium-chat-tag">YOUR BRIEF · FINTECH</span>
            <strong>A development worth your attention</strong>
            <p>A verified technology story matches the topics and region you selected.</p>
            <span className="premium-chat-why">WHY IT MATTERS TO YOU</span>
            <p>
              We would explain its practical relevance here, then link to the full report and
              original sources.
            </p>
            <span className="premium-chat-link">Read the report ↗</span>
            <small>9:41</small>
          </div>
        </div>
      </div>
    </div>
  );
}
