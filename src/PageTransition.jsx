import RoleCat from './BookloopMascot.jsx';
import './PageTransition.css';

export default function PageTransition({ active, direction = 'forward' }) {
  if (!active) return null;

  return (
    <div className="bookloop-page-transition" aria-hidden="true">
      <div className={`bookloop-transition-curtain${direction === 'backward' ? ' is-reverse' : ''}`}>
        <RoleCat
          type="seller"
          className={`bookloop-transition-cat${direction === 'backward' ? ' is-reverse' : ''}`}
        />
      </div>
    </div>
  );
}
