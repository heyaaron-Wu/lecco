#define main core_fixture_main
#include "../tests/fixture.c"
#undef main

static int setup_address(void)
{
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    struct ifreq req = {.ifr_name = "eth0"};
    if (fd < 0 || ioctl(fd, SIOCGIFFLAGS, &req)) return 1;
    strcpy(req.ifr_newname, "usb0");
    if (ioctl(fd, SIOCSIFNAME, &req)) return 1;
    strcpy(req.ifr_name, "usb0");
    struct sockaddr_in address = {.sin_family = AF_INET};
    if (inet_pton(AF_INET, "192.168.66.1", &address.sin_addr) != 1) return 1;
    memcpy(&req.ifr_addr, &address, sizeof(address));
    if (ioctl(fd, SIOCSIFADDR, &req)) return 1;
    address.sin_addr.s_addr = htonl(0xffffff00);
    memcpy(&req.ifr_netmask, &address, sizeof(address));
    if (ioctl(fd, SIOCSIFNETMASK, &req) || ioctl(fd, SIOCGIFFLAGS, &req)) return 1;
    req.ifr_flags |= IFF_UP;
    return ioctl(fd, SIOCSIFFLAGS, &req) != 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && !strcmp(argv[1], "usb-fixture")) return setup_address();
    return core_fixture_main(argc, argv);
}
