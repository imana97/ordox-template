// Parse Cloud Code
// Define your cloud functions here

Parse.Cloud.define('hello', (req) => {
  return 'Hello from Parse Cloud Code!';
});

// ============================================
// DEMO JOBS - No data changes
// ============================================

Parse.Cloud.job('sampleJob', async (request) => {
  const { userId, action } = request.params;
  const timestamp = new Date().toISOString();
  
  console.log(`[Manual Job] Triggered at ${timestamp}`);
  console.log(`[Manual Job] User ID: ${userId || 'System'}`);
  console.log(`[Manual Job] Action: ${action || 'Demo action'}`);
  
  // Simulate manual task steps
  console.log('[Manual Job] Step 1: Preparing...');
  await new Promise(resolve => setTimeout(resolve, 500));
  
  console.log('[Manual Job] Step 2: Processing...');
  await new Promise(resolve => setTimeout(resolve, 500));
  
  console.log('[Manual Job] Step 3: Finalizing...');
  await new Promise(resolve => setTimeout(resolve, 500));
  
  return {
    success: true,
    message: 'Manual demo job completed successfully',
    timestamp: timestamp,
    stepsCompleted: 3,
    note: 'This job was triggered manually'
  };
});


