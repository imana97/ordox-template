import PlaceholderScreen from '../screens/PlaceholderScreen';

export interface ScreenConfig {
  name: string;
  component: React.ComponentType<any>;
  route: string;
}

export const screens: ScreenConfig[] = [
  { 
    name: 'Home', 
    component: PlaceholderScreen, 
    route: '/' 
  }
];

