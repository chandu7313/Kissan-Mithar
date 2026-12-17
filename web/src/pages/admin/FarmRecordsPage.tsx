import React, { useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { FarmRecordsOverview } from '../../components/farmers/FarmRecordsOverview.js';
import { Button, PageHeader } from '../../components/ui/index.js';

/** Sidebar → Farm Records: the record books farmers keep in the app. */
export const FarmRecordsPage: React.FC<{ onOpenFarmer: (farmerId: string) => void }> = ({ onOpenFarmer }) => {
  // The page stays mounted between visits; Refresh loads everything again.
  const [loadCount, setLoadCount] = useState(0);

  return (
    <div className="ui-page">
      <PageHeader
        icon={BookOpen}
        crumbs={['Farmers & Advisory', 'Farm Records']}
        title="Farm Records"
        subtitle="What farmers record in the app: spending, sales, dues and crops, by district and by farmer."
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={() => setLoadCount((n) => n + 1)}>
            Refresh
          </Button>
        }
      />
      <FarmRecordsOverview key={loadCount} onOpenFarmer={onOpenFarmer} />
    </div>
  );
};
