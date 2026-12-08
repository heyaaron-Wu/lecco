'use strict';
import {collect_devices} from 'lecco.precision-observe';
import {lan_scope,lan_access_points,neighbours} from 'lecco.lan-devices';

const fixtures={
 '/tmp/dhcp.leases':'0 02:00:00:00:00:01 192.0.2.10 sample *\n',
 '/proc/net/arp':'IP address HW type Flags HW address Mask Device\n'+
  '192.0.2.10 0x1 0x2 02:00:00:00:00:01 * br-custom\n'+
  '192.0.2.11 0x1 0x2 02:00:00:00:00:02 * usb0\n'+
  '192.0.2.12 0x1 0x2 02:00:00:00:00:03 * br-iot\n',
};
const io={
 lstat:path=>fixtures[path]!=null?{type:'file',uid:0,gid:0,nlink:1,size:length(fixtures[path])}:null,
 readfile:path=>fixtures[path],
};
function expect(name,value){
 if(!value)die(name);
 print('PASS ',name,'\n');
}
const active=collect_devices(io,1796600000,'br-custom');
expect('ARP filters by the discovered LAN device',length(active.rows)==1&&active.sources.arp);
expect('DHCP name is retained when the same identity is in ARP',active.rows[0].hostname=='sample'&&active.rows[0].observation=='NEIGHBOUR_RECORD');
const unknown=collect_devices(io,1796600000,null);
expect('missing LAN identity still returns the DHCP lease without ARP',length(unknown.rows)==1&&!unknown.sources.arp&&unknown.rows[0].observation=='LEASE_ONLY');
expect('invalid interface syntax never enables ARP fallback',!collect_devices(io,1796600000,'br-lan;ip').sources.arp);
const filtered=neighbours('2001:db8::1 dev br-custom lladdr 02:00:00:00:00:01 REACHABLE\n'+
 '2001:db8::2 dev usb0 lladdr 02:00:00:00:00:02 REACHABLE','br-custom',1796600000);
expect('neighbour input remains scoped to the same LAN device',length(filtered)==1&&filtered[0].ipv6=='2001:db8::1');
const live=[
 {interface:'lan',up:true,l3_device:'br-home'},
 {interface:'studio',up:true,l3_device:'br-studio'},
 {interface:'guest',up:true,l3_device:'br-home.30',proto:'static'},
 {interface:'iot',up:true,l3_device:'br-iot',proto:'static'},
 {interface:'wan',up:true,l3_device:'usb0'},
 {interface:'lanAlias',up:true,l3_device:'usb0'},
 {interface:'tunnel',up:true,l3_device:'tun0',route:[{target:'::',mask:0}]},
 {interface:'sleeping',up:false,l3_device:'br-down'},
];
const zones={
 local:{name:'lan',network:['lan','studio','lanAlias','tunnel','sleeping']},
 guest:{name:'guest',network:'guest iot'},
 uplink:{name:'wan',network:['wan'],masq:'1'},
};
const pools={a:{interface:'guest',ignore:'0'},b:{interface:'iot',ignore:'1',ra:'server'}};
const scoped=lan_scope(live,zones,pools,[{device:'usb0',flags:1}]);
expect('all four local L3 devices identified including VLAN and IPv6-only guest',
 join(',',scoped.devices)=='br-home,br-studio,br-home.30,br-iot');
expect('USB alias and IPv6 default tunnel remain out of LAN scope',
 index(scoped.devices,'usb0')<0&&index(scoped.devices,'tun0')<0);
const aps=lan_access_points(['hostapd.ap0','hostapd.ap1','hostapd.ap2','hostapd.vlan','hostapd.wanap','hostapd.sta','hostapd.orphan'],{
 radio0:{interfaces:[
  {ifname:'ap0',config:{mode:'ap',network:['lan']}},
  {ifname:'ap1',config:{mode:'ap',network:['lan']}},
  {ifname:'ap2',config:{mode:'ap',network:['studio']}},
  {ifname:'vlan',config:{mode:'ap',network:['guest']}},
  {ifname:'wanap',config:{mode:'ap',network:['lan','wan']}},
  {ifname:'sta',config:{mode:'sta',network:['lan']}},
 ]},
},scoped,()=>false);
expect('all four trusted SSIDs including VLAN AP, without WAN, STA or orphan',
 join(',',aps.aps)=='hostapd.ap0,hostapd.ap1,hostapd.ap2,hostapd.vlan');
const bridged=lan_access_points(['hostapd.ap0','hostapd.ap1'],null,scoped,
 (dev,iface)=>dev=='br-studio'&&iface=='ap1');
expect('fallback requires exact bridge port when wireless metadata unavailable',join(',',bridged.aps)=='hostapd.ap1');
const multiple=collect_devices(io,1796600000,['br-custom','br-iot']);
expect('multi-LAN ARP retains both local devices and excludes USB',
 length(multiple.rows)==2&&multiple.rows[1].ip=='192.0.2.12');
const all=neighbours('2001:db8::1 dev br-home lladdr 02:00:00:00:00:01 REACHABLE\n'+
 '2001:db8:30::1 dev br-home.30 lladdr 02:00:00:00:00:02 DELAY\n'+
 '2001:db8:1::2 dev usb0 lladdr 02:00:00:00:00:03 REACHABLE','br-home.30',1796600000);
expect('VLAN neighbour is visible without attributing uplink or another LAN',length(all)==1&&all[0].ipv6=='2001:db8:30::1');
print('LAN_SOURCE_NATIVE_PASS\n');
