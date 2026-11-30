import type { Components } from 'react-markdown'

/** Shared react-markdown overrides: tables scroll inside a bordered box instead of stretching the bubble. */
export const MD: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="md-table">
      <table {...props} />
    </div>
  ),
}
